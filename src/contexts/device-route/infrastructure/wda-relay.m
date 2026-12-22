// Mobile Runner reverse relay (the iPhone's "adb reverse"). The Runner inserts this file into the WebDriverAgent it builds
// (wda-relay.mjs, before `@implementation FBWebServer`) and calls MRRelayStart() once the agent serves. It does nothing unless the
// Runner set MR_RELAY_PORT and MR_RELAY_TOKEN (xcodebuild hands TEST_RUNNER_* variables to the agent without the prefix).
//
// Protocol, over connections that the Mac opens to MR_RELAY_PORT (usbmux on the cable, the CoreDevice tunnel or the Wi-Fi):
//   Mac -> phone  "MRR1 <token> <port>\n"   joins the pool of `port`; the phone then listens on 127.0.0.1:<port> (loopback only).
//   phone -> Mac  "R"                         the connection is in the pool and 127.0.0.1:<port> listens.
//   phone -> Mac  "E"                         refused (wrong token, bad line, or the port is taken on the phone); then closed.
//   phone -> Mac  "C"                         an app connected to 127.0.0.1:<port>: from here on the bytes are the app's, both ways.
// Every connection the Mac closes while idle leaves the pool; the last one gone closes the listener, and the app connections still
// waiting for a pool connection with it. No timer anywhere: each step follows a socket event.

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <sys/socket.h>
#include <unistd.h>

static dispatch_queue_t MRRelayQueue;
static NSString *MRRelayToken;
static NSMutableDictionary<NSNumber *, NSMutableArray<NSNumber *> *> *MRRelayIdle;     // port -> pool connections (fds)
static NSMutableDictionary<NSNumber *, dispatch_source_t> *MRRelayIdleWatch;              // pool fd -> its read watch
static NSMutableDictionary<NSNumber *, NSMutableArray<NSNumber *> *> *MRRelayWaiting;  // port -> app connections waiting
static NSMutableDictionary<NSNumber *, dispatch_source_t> *MRRelayListeners;              // port -> 127.0.0.1 listener
static dispatch_source_t MRRelayServer;                                                    // the relay port, kept for the life of the agent

static void MRRelaySetup(int fd)
{
  int on = 1;
  setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof(on));
  setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof(on));
}

static BOOL MRRelaySend(int fd, char byte)
{
  // A fresh socket always has room for one byte; a failure means the peer is gone.
  return send(fd, &byte, 1, 0) == 1;
}

/** Copies one direction; when it ends and what it read is written, the other side stops writing too, and the second end closes the pair. */
static void MRRelayPipe(int to, dispatch_io_t source, dispatch_io_t sink, void (^ended)(void))
{
  // A barrier on `sink` would wait for its own pending read too (the other direction): the writes are counted instead.
  __block NSUInteger pending = 0;
  __block BOOL finished = NO;
  void (^finishIfDrained)(void) = ^{
    if (!finished || pending > 0) { return; }
    shutdown(to, SHUT_WR);
    ended();
  };
  dispatch_io_read(source, 0, SIZE_MAX, MRRelayQueue, ^(bool done, dispatch_data_t data, int error) {
    if (data != NULL && dispatch_data_get_size(data) > 0) {
      pending++;
      dispatch_io_write(sink, 0, data, MRRelayQueue, ^(bool writeDone, dispatch_data_t rest, int writeError) {
        if (writeError != 0) { dispatch_io_close(source, DISPATCH_IO_STOP); }
        if (writeDone) { pending--; finishIfDrained(); }
      });
    }
    if (done) { finished = YES; finishIfDrained(); }
  });
}

static void MRRelaySplice(int app, int pool)
{
  __block int open = 2;
  __block dispatch_io_t appIO = nil, poolIO = nil;
  void (^ended)(void) = ^{
    if (--open > 0) { return; }
    dispatch_io_close(appIO, 0);
    dispatch_io_close(poolIO, 0);
  };
  appIO = dispatch_io_create(DISPATCH_IO_STREAM, app, MRRelayQueue, ^(int error) { close(app); });
  poolIO = dispatch_io_create(DISPATCH_IO_STREAM, pool, MRRelayQueue, ^(int error) { close(pool); });
  if (appIO == nil || poolIO == nil) { close(app); close(pool); return; }
  dispatch_io_set_low_water(appIO, 1);
  dispatch_io_set_low_water(poolIO, 1);
  MRRelayPipe(pool, appIO, poolIO, ended);
  MRRelayPipe(app, poolIO, appIO, ended);
}

/** Pairs waiting app connections with idle pool connections of the same port. */
static void MRRelayMatch(NSNumber *port)
{
  NSMutableArray<NSNumber *> *idle = MRRelayIdle[port];
  NSMutableArray<NSNumber *> *waiting = MRRelayWaiting[port];
  while (idle.count > 0 && waiting.count > 0) {
    NSNumber *pool = idle.firstObject;
    [idle removeObjectAtIndex:0];
    dispatch_source_t watch = MRRelayIdleWatch[pool];
    [MRRelayIdleWatch removeObjectForKey:pool];
    if (watch != nil) { dispatch_source_cancel(watch); }
    if (!MRRelaySend(pool.intValue, 'C')) { close(pool.intValue); continue; }
    NSNumber *app = waiting.firstObject;
    [waiting removeObjectAtIndex:0];
    MRRelaySplice(app.intValue, pool.intValue);
  }
}

static void MRRelayCloseListener(NSNumber *port)
{
  dispatch_source_t listener = MRRelayListeners[port];
  [MRRelayListeners removeObjectForKey:port];
  if (listener != nil) { dispatch_source_cancel(listener); }
  for (NSNumber *app in MRRelayWaiting[port]) { close(app.intValue); }
  [MRRelayWaiting removeObjectForKey:port];
}

static BOOL MRRelayListen(NSNumber *port)
{
  if (MRRelayListeners[port] != nil) { return YES; }
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) { return NO; }
  int on = 1;
  setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
  struct sockaddr_in address = { .sin_len = sizeof(address), .sin_family = AF_INET, .sin_port = htons(port.unsignedShortValue) };
  address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (bind(fd, (struct sockaddr *)&address, sizeof(address)) != 0 || listen(fd, 64) != 0) { close(fd); return NO; }
  fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
  dispatch_source_t source = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)fd, 0, MRRelayQueue);
  dispatch_source_set_event_handler(source, ^{
    for (;;) {
      int app = accept(fd, NULL, NULL);
      if (app < 0) { break; }
      fcntl(app, F_SETFL, fcntl(app, F_GETFL) & ~O_NONBLOCK);
      MRRelaySetup(app);
      NSMutableArray<NSNumber *> *waiting = MRRelayWaiting[port] ?: (MRRelayWaiting[port] = [NSMutableArray array]);
      [waiting addObject:@(app)];
    }
    MRRelayMatch(port);
  });
  dispatch_source_set_cancel_handler(source, ^{ close(fd); });
  MRRelayListeners[port] = source;
  dispatch_resume(source);
  return YES;
}

/** A pool connection that turns readable while idle was closed by the Mac (or broke): it leaves the pool. */
static void MRRelayWatchIdle(NSNumber *port, int fd)
{
  dispatch_source_t watch = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)fd, 0, MRRelayQueue);
  __block BOOL dropped = NO;
  dispatch_source_set_event_handler(watch, ^{
    // The Mac never writes to an idle connection: anything readable is its end (or a broken one).
    dropped = YES;
    dispatch_source_cancel(watch);
  });
  dispatch_source_set_cancel_handler(watch, ^{
    if (!dropped) { return; }
    [MRRelayIdleWatch removeObjectForKey:@(fd)];
    [MRRelayIdle[port] removeObject:@(fd)];
    close(fd);
    if (MRRelayIdle[port].count == 0) { MRRelayCloseListener(port); }
  });
  MRRelayIdleWatch[@(fd)] = watch;
  dispatch_resume(watch);
}

static BOOL MRRelaySameToken(NSString *given)
{
  NSData *left = [given dataUsingEncoding:NSUTF8StringEncoding];
  NSData *right = [MRRelayToken dataUsingEncoding:NSUTF8StringEncoding];
  if (left.length != right.length) { return NO; }
  const unsigned char *a = (const unsigned char *)left.bytes, *b = (const unsigned char *)right.bytes;
  unsigned char difference = 0;
  for (NSUInteger index = 0; index < left.length; index++) { difference |= a[index] ^ b[index]; }
  return difference == 0;
}

static void MRRelayHello(int fd, NSString *line)
{
  NSArray<NSString *> *parts = [line componentsSeparatedByString:@" "];
  NSInteger port = parts.count == 3 ? parts[2].integerValue : 0;
  if (parts.count != 3 || ![parts[0] isEqualToString:@"MRR1"] || !MRRelaySameToken(parts[1]) || port < 1 || port > 65535 || !MRRelayListen(@(port))) {
    MRRelaySend(fd, 'E');
    close(fd);
    return;
  }
  if (!MRRelaySend(fd, 'R')) { close(fd); return; }
  NSMutableArray<NSNumber *> *idle = MRRelayIdle[@(port)] ?: (MRRelayIdle[@(port)] = [NSMutableArray array]);
  [idle addObject:@(fd)];
  MRRelayWatchIdle(@(port), fd);
  MRRelayMatch(@(port));
}

/** Reads the hello line of a new pool connection byte by byte (it is short), then hands the connection to the pool. */
static void MRRelayAccepted(int fd)
{
  MRRelaySetup(fd);
  NSMutableData *line = [NSMutableData data];
  dispatch_source_t reader = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)fd, 0, MRRelayQueue);
  __block BOOL handed = NO;
  dispatch_source_set_event_handler(reader, ^{
    char byte;
    ssize_t count = recv(fd, &byte, 1, 0);
    if (count <= 0 || line.length > 200) { dispatch_source_cancel(reader); return; }
    if (byte != '\n') { [line appendBytes:&byte length:1]; return; }
    handed = YES;
    dispatch_source_cancel(reader);
  });
  dispatch_source_set_cancel_handler(reader, ^{
    if (!handed) { close(fd); return; }
    MRRelayHello(fd, [[NSString alloc] initWithData:line encoding:NSUTF8StringEncoding] ?: @"");
  });
  dispatch_resume(reader);
}

static void MRRelayStart(void)
{
  NSDictionary<NSString *, NSString *> *env = NSProcessInfo.processInfo.environment;
  NSInteger port = env[@"MR_RELAY_PORT"].integerValue;
  NSString *token = env[@"MR_RELAY_TOKEN"];
  if (port < 1 || port > 65535 || token.length < 32) { return; }
  MRRelayToken = token;
  MRRelayQueue = dispatch_queue_create("dev.mobilerunner.relay", DISPATCH_QUEUE_SERIAL);
  MRRelayIdle = [NSMutableDictionary dictionary];
  MRRelayIdleWatch = [NSMutableDictionary dictionary];
  MRRelayWaiting = [NSMutableDictionary dictionary];
  MRRelayListeners = [NSMutableDictionary dictionary];
  // Every interface, IPv6 and IPv4 alike: the cable (usbmux) and the CoreDevice tunnel arrive on different ones. The token guards it.
  int fd = socket(AF_INET6, SOCK_STREAM, 0);
  if (fd < 0) { return; }
  int on = 1, off = 0;
  setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
  setsockopt(fd, IPPROTO_IPV6, IPV6_V6ONLY, &off, sizeof(off));
  struct sockaddr_in6 address = { .sin6_len = sizeof(address), .sin6_family = AF_INET6, .sin6_port = htons((uint16_t)port), .sin6_addr = in6addr_any };
  if (bind(fd, (struct sockaddr *)&address, sizeof(address)) != 0 || listen(fd, 64) != 0) {
    [FBLogger logFmt:@"Mobile Runner relay could not listen on port %ld", (long)port];
    close(fd);
    return;
  }
  fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
  dispatch_source_t source = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)fd, 0, MRRelayQueue);
  dispatch_source_set_event_handler(source, ^{
    for (;;) {
      int accepted = accept(fd, NULL, NULL);
      if (accepted < 0) { break; }
      fcntl(accepted, F_SETFL, fcntl(accepted, F_GETFL) & ~O_NONBLOCK);
      MRRelayAccepted(accepted);
    }
  });
  dispatch_resume(source);
  MRRelayServer = source;
  [FBLogger logFmt:@"MobileRunnerRelayHere->%ld<-MobileRunnerRelayHere", (long)port];
}

