import type { useLiveScreen } from '../../../../live-screen/stream/hooks/use-live-screen';
import type { RefObject } from 'react';

export type Screen = Pick<ReturnType<typeof useLiveScreen>, 'meta' | 'interactive'>;
export type Options = Screen & { sessionId: string; canvas: RefObject<HTMLCanvasElement | null>; ios: boolean; picking: boolean; onPickEnd?: () => void; setNotice: (text: string | ((current: string) => string)) => void };
