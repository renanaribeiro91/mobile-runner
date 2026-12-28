import type { useLiveTouch } from '../hooks/use-live-touch';
import type { RefObject } from 'react';
import type { Point, Input } from './device-input.types';

export type Options = { interactive: boolean; ios: boolean; live: ReturnType<typeof useLiveTouch>; size: RefObject<{ height: number } | null>; toDevice: (event: { clientX: number; clientY: number }) => Point | null; send: (input: Input) => Promise<void>; onTyping: () => void };
