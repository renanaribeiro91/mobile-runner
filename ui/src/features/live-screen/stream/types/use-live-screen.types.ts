import type { Cut } from './screen-worker.types';

/** Whose picture it is: the device of a session, or a phone mirrored with no session. */
export type ScreenTarget = { sessionId: string } | { deviceId: string };
/** `lost`: the phone went away and the core is bringing the picture back; the last one stays on the canvas, and a drop too short to notice is never shown. */
export type ScreenStatus = 'connecting' | 'live' | 'lost' | 'ended' | 'unsupported';
export type ScreenEvent = { sessionId?: string; deviceId?: string; kind: 'meta' | 'video' | 'image' | 'wait' | 'hint' | 'lost' | 'end'; width?: number; height?: number; interactive?: boolean; cut?: Cut; data?: Uint8Array; key?: boolean; past?: boolean; reason?: string; detail?: string; text?: string; guide?: ScreenGuide };
/** What the person does on the device for its screen to come, in the order it is done. */
export type ScreenGuide = { title: string; steps: string[] };
export type Size = { width: number; height: number };
/** What the device says about its picture, beside the picture's own state. `guide`: the screen waits for the person to start it on the device. */
export type StreamState = { problem: string; waiting: string; guide: ScreenGuide | null; interactive: boolean; dimensions: Size | null };
