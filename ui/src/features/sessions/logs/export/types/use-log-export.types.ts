import type { LogEvent } from '../../reading/types/log-model.types';
import type { LogFilters } from '../../filters/hooks/use-log-filters';

export type Options = { sessionId: string; fileName: string; title: string; about: [string, string][]; rows: LogEvent[]; events: LogEvent[]; entries?: LogEvent[]; filter: LogFilters['filter'] };
