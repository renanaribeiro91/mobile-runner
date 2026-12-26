import type { LogEvent } from './log-model.types';
import type { RefObject } from 'react';

export type Options = { sessionId: string; active: boolean; visible: boolean; ended: boolean; entries?: LogEvent[]; /** Whether the person is reading above the newest line. */ reading: RefObject<() => boolean> };
