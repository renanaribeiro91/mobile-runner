import type { RefObject } from 'react';
import type { Point, Input } from './device-input.types';

export type Options = { interactive: boolean; ios: boolean; size: RefObject<{ height: number } | null>; toDevice: (event: { clientX: number; clientY: number }) => Point | null; send: (input: Input) => void; onTyping: () => void };
