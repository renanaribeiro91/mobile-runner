import type { TabProblem } from '../../../workspace/tabs/types/tab-notice.types';

/** How long the DevTools frontend has to load before the tab says it did not open: the person is never left on an endless "Abrindo". */
export const FRAME_DEADLINE_MS = 20000;
export const FRAME_TIMEOUT: TabProblem = { kind: 'failed', reason: 'O inspetor não abriu a tempo.' };
