// @ts-check
/** `send` repeats only when the request cannot have reached the device (`maybeSent` marks a timeout or an unreadable answer): a tap already applied is never tapped twice. */
export const RETRIED = ['observe', 'send', 'wait', 'screenshot'];
