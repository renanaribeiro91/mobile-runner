import type { LogEvent } from './log-model.types';
import type { LogFilters } from '../hooks/use-log-filters';

export type Options = { sessionId: string; fileName: string; title: string; about: [string, string][]; rows: LogEvent[]; events: LogEvent[]; entries?: LogEvent[]; filter: LogFilters['filter'] };
