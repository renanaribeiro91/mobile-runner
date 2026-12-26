import type { RefObject } from 'react';
import type { ScreenStatus } from '../../../../live-screen/stream/types/use-live-screen.types';

export type Options = { sessionId: string; fileName: string; canvas: RefObject<HTMLCanvasElement | null>; status: ScreenStatus; shot: () => Promise<Uint8Array | null>; onKeep: (keep: boolean) => void; setNotice: (text: string) => void };
