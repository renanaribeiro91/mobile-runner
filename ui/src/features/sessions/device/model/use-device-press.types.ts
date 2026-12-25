import type { Point, Timed, Input } from './device-input.types';

export type Press = { start: Point; last: Point; at: number; live: boolean; path: Timed[] };
export type Options = { sessionId: string; interactive: boolean; ios: boolean; toDevice: (event: { clientX: number; clientY: number }) => Point | null; send: (input: Input) => void };
