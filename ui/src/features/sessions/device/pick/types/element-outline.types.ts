import type { Rect } from '../../../agent/mark/types/agent-mark.types';

/** The element under the pointer, as the page answers: its place on the picture and its size in the page. */
export type Found = { ok: boolean; name?: string; width?: number; height?: number; box?: Rect };
