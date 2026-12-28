import type { Screen } from '../../touch/types/use-screen-touch.types';

export type Options = { sessionId: string; picking: boolean; size: Screen['meta']; onFail: (error: unknown) => void; onEnd?: () => void };
