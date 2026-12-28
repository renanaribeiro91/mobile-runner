/** Whose picture it is: the device of a session, or a phone mirrored with no session. */
export type ScreenTarget = { sessionId: string } | { deviceId: string };
/** `lost`: the phone went away and the core is bringing the picture back; the last one stays on the canvas, and a drop too short to notice is never shown. */
export type ScreenStatus = 'connecting' | 'live' | 'lost' | 'ended' | 'unsupported';
export type ScreenEvent = { sessionId?: string; deviceId?: string; kind: 'meta' | 'h264' | 'image' | 'wait' | 'hint' | 'lost' | 'end'; width?: number; height?: number; interactive?: boolean; data?: Uint8Array; key?: boolean; past?: boolean; reason?: string; detail?: string; text?: string; guide?: ScreenGuide };
/** A better way to see the device, that only the person can choose, in the order it is done. */
export type ScreenGuide = { title: string; steps: string[] };
export type Size = { width: number; height: number };
/** What the device says about its picture, beside the picture's own state. With a `guide`, what is on screen is only the reserve: it is not live yet. */
export type StreamState = { problem: string; waiting: string; guide: ScreenGuide | null; interactive: boolean; dimensions: Size | null };
