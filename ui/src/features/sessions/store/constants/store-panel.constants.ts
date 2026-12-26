import type { TabProblem } from '../../workspace/tabs/types/tab-notice.types';

/** Said when the first reading takes too long (`useSlow`): the person never waits on an endless "Procurando". */
export const STORE_SLOW: TabProblem = { kind: 'failed', reason: 'O app demorou para responder sobre o store.' };
