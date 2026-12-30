// @ts-check
/**
 * The small macOS program that shows a Simulator's screen and touches it the way Xcode's own Simulator window does, through Xcode's frameworks: nothing is installed or opened in it.
 * `<udid> <frames per second>` writes a JPEG to stdout whenever the screen changes and takes the finger from stdin, one event a line (`down|move|up x y`, each from 0 to 1 of the screen).
 * These frameworks have no public contract, so everything is asked for before use: stderr says `unsupported` or `missing` when there is no picture, `off` when the Simulator is not on, and `look` when there is one but no touch,
 * and the Simulator's control does what this cannot.
 */
export const SIMULATOR_SOURCE = String.raw`import AppKit
import CoreImage
import IOSurface
import ObjectiveC

func fail(_ reason: String) -> Never { FileHandle.standardError.write((reason + "\n").data(using: .utf8)!); exit(2) }
signal(SIGPIPE, SIG_DFL)
let arguments = CommandLine.arguments
guard arguments.count > 2 else { fail("usage") }
let every = 1 / (Double(arguments[2]) ?? 60)
let developer = ProcessInfo.processInfo.environment["DEVELOPER_DIR"] ?? (try? FileManager.default.destinationOfSymbolicLink(atPath: "/var/db/xcode_select_link")) ?? "/Applications/Xcode.app/Contents/Developer"
guard dlopen("/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator", RTLD_NOW) != nil else { fail("unsupported") }
// Xcode 27.3 moved it from the developer folder to the shared one.
let kit = ["/Library/PrivateFrameworks", "/../SharedFrameworks"].lazy.compactMap { dlopen(developer + $0 + "/SimulatorKit.framework/SimulatorKit", RTLD_NOW) }.first
typealias Message = @convention(c) (UnsafePointer<CGPoint>, UnsafePointer<CGPoint>?, UInt32, UInt, CGSize, UInt64) -> UnsafeMutableRawPointer?
let message = kit.flatMap { dlsym($0, "IndigoHIDMessageForMouseNSEvent") }.map { unsafeBitCast($0, to: Message.self) }
func look() { FileHandle.standardError.write("look\n".data(using: .utf8)!) }
if message == nil { look() }

func call<T>(_ target: AnyObject, _ name: String, as type: T.Type) -> (T, Selector) {
  let selector = NSSelectorFromString(name)
  guard target.responds(to: selector), let method = target.method(for: selector) else { fail("unsupported") }
  return (unsafeBitCast(method, to: type), selector)
}
func value(_ target: AnyObject, _ name: String) -> AnyObject? { target.responds(to: NSSelectorFromString(name)) ? target.perform(NSSelectorFromString(name))?.takeUnretainedValue() : nil }

guard let service = NSClassFromString("SimServiceContext") as AnyObject? else { fail("unsupported") }
let (shared, sharedName) = call(service, "sharedServiceContextForDeveloperDir:error:", as: (@convention(c) (AnyObject, Selector, NSString, UnsafeMutablePointer<NSError?>?) -> AnyObject?).self)
guard let context = shared(service, sharedName, developer as NSString, nil) else { fail("unsupported") }
let (devices, devicesName) = call(context, "defaultDeviceSetWithError:", as: (@convention(c) (AnyObject, Selector, UnsafeMutablePointer<NSError?>?) -> AnyObject?).self)
guard let set = devices(context, devicesName, nil), let all = value(set, "devices") as? [NSObject],
  let device = all.first(where: { ($0.value(forKey: "UDID") as? NSUUID)?.uuidString == arguments[1] }), let io = value(device, "io"),
  (device.value(forKey: "state") as? NSNumber)?.intValue == 3 || { fail("off") }(),
  let screen = (value(io, "ioPorts") as? [NSObject])?.compactMap({ value($0, "descriptor") }).first(where: { value($0, "framebufferSurface") != nil }) else { fail("missing") }

let work = DispatchQueue(label: "frames"), images = CIContext(options: [.cacheIntermediates: false]), space = CGColorSpaceCreateDeviceRGB()
// The Simulator draws as the phone is built, standing; how the app is turned (1 standing, 2 upside down, 3 and 4 lying) comes apart. Asked by message: the answer is a stand-in for an object of another process.
let ask = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "objc_msgSend").map { unsafeBitCast($0, to: (@convention(c) (AnyObject, Selector) -> UInt32).self) }
func turned() -> UInt32 { value(screen, "screenProperties").flatMap { ask?($0, NSSelectorFromString("uiOrientation")) } ?? 1 }
let upright: [UInt32: CGImagePropertyOrientation] = [2: .down, 3: .right, 4: .left]
var position = turned()
var pending = false, next = 0.0
func write() {
  pending = false
  guard let surface = value(screen, "framebufferSurface") else { return }
  let image = CIImage(ioSurface: unsafeBitCast(surface, to: IOSurfaceRef.self)).oriented(upright[position] ?? .up)
  guard let jpeg = images.jpegRepresentation(of: image, colorSpace: space, options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.7]) else { return }
  FileHandle.standardOutput.write(jpeg)
}
func changed() {
  if pending { return }
  pending = true
  let now = ProcessInfo.processInfo.systemUptime, at = max(now, next)
  next = at + every
  if at > now { work.asyncAfter(deadline: .now() + (at - now), execute: write) } else { write() }
}
let frame: @convention(block) () -> Void = { changed() }
let surfaces: @convention(block) (AnyObject?, AnyObject?) -> Void = { _, _ in changed() }
let properties: @convention(block) (AnyObject?) -> Void = { _ in position = turned(); changed() }
let (watch, watchName) = call(screen, "registerScreenCallbacksWithUUID:callbackQueue:frameCallback:surfacesChangedCallback:propertiesChangedCallback:", as: (@convention(c) (AnyObject, Selector, NSUUID, DispatchQueue, AnyObject, AnyObject, AnyObject) -> Void).self)
watch(screen, watchName, NSUUID(), work, unsafeBitCast(frame, to: AnyObject.self), unsafeBitCast(surfaces, to: AnyObject.self), unsafeBitCast(properties, to: AnyObject.self))
work.async(execute: write)

let hand: AnyObject? = {
  guard message != nil, let type = NSClassFromString("_TtC12SimulatorKit24SimDeviceLegacyHIDClient") as? NSObject.Type, let made = (type as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue() else { return nil }
  let (open, openName) = call(made, "initWithDevice:error:", as: (@convention(c) (AnyObject, Selector, AnyObject, UnsafeMutablePointer<NSError?>?) -> AnyObject?).self)
  return open(made, openName, device, nil)
}()
// A finger that starts at the bottom edge is the system's: it goes home, as on the phone.
let bottom: UInt64 = 3
var edge: UInt64 = 0
func touch(_ kind: UInt, _ x: Double, _ y: Double) {
  if kind == 1 { edge = y > 0.975 ? bottom : 0 }
  let turn = work.sync { position }
  var point = turn == 2 ? CGPoint(x: 1 - x, y: 1 - y) : turn == 3 ? CGPoint(x: y, y: 1 - x) : turn == 4 ? CGPoint(x: 1 - y, y: x) : CGPoint(x: x, y: y)
  guard let hand, let event = message?(&point, nil, 0x32, kind, CGSize(width: 1, height: 1), edge) else { return }
  let (send, sendName) = call(hand, "sendWithMessage:freeWhenDone:completionQueue:completion:", as: (@convention(c) (AnyObject, Selector, UnsafeMutableRawPointer, Bool, DispatchQueue?, AnyObject?) -> Void).self)
  send(hand, sendName, event, true, nil, nil)
}
if message != nil && hand == nil { look() }
// A still screen draws nothing new: the empty line says the Simulator is still there, and one that was shut down ends the picture.
Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in
  guard (device.value(forKey: "state") as? NSNumber)?.intValue == 3 else { fail("off") }
  FileHandle.standardError.write("\n".data(using: .utf8)!)
}
Thread.detachNewThread {
  while let line = readLine() {
    let parts = line.split(separator: " ")
    guard parts.count == 3, let kind = ["down": 1, "up": 2, "move": 6][String(parts[0])] as UInt?, let x = Double(parts[1]), let y = Double(parts[2]) else { continue }
    DispatchQueue.main.async { touch(kind, x, y) }
  }
  exit(0)
}
RunLoop.main.run()
`;
