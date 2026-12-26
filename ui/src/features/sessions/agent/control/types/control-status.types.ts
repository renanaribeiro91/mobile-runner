import type { NoticeTone } from '../../../workspace/notices/types/session-notice.types';

export type Capabilities = { state?: string; code?: string; reason?: string; action?: 'retry' | 'recheck'; mode?: string; modeCode?: string; openOnNetwork?: boolean };
export type ControlNotice = { tone: NoticeTone; title: string; text: string; action?: 'retry' | 'recheck' };
