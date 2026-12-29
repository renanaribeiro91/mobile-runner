#import <Foundation/Foundation.h>

/// Says how far the App Store is with a program, by the path it has or will have: a line with the percentage each time it changes, and "-" when the App Store leaves it. Ends when stdin closes.
@interface Follower : NSObject
@property int last;
@end

@implementation Follower
- (void)observeValueForKeyPath:(NSString *)key ofObject:(id)progress change:(NSDictionary *)change context:(void *)context {
  int percent = (int)([(NSProgress *)progress fractionCompleted] * 100);
  @synchronized(self) {
    if (percent == self.last) return;
    self.last = percent;
    printf("%d\n", percent);
    fflush(stdout);
  }
}
@end

int main(int count, const char **given) {
  @autoreleasepool {
    for (int at = 1; at < count; at++) {
      [NSProgress addSubscriberForFileURL:[NSURL fileURLWithPath:@(given[at])] withPublishingHandler:^(NSProgress *progress) {
        Follower *follower = [Follower new];
        follower.last = -1;
        [progress addObserver:follower forKeyPath:@"fractionCompleted" options:NSKeyValueObservingOptionInitial context:nil];
        return ^{
          [progress removeObserver:follower forKeyPath:@"fractionCompleted"];
          printf("-\n");
          fflush(stdout);
        };
      }];
    }
    NSFileHandle.fileHandleWithStandardInput.readabilityHandler = ^(NSFileHandle *input) { if (!input.availableData.length) exit(0); };
    [NSRunLoop.mainRunLoop run];
  }
}
