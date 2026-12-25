// @ts-check
import { NO_SQLITE } from './inspector-text.constants.mjs';

/** What a mode cannot read, known before the tab is opened, so the tab says it up front with what to do instead of failing after a click. @param {string | undefined} platform @returns {{ sqlite?: string }} */
export const inspectorLimits = platform => platform === 'web' ? { sqlite: NO_SQLITE } : {};

/** Unavailable (the page or device does not offer the reading; retrying changes nothing) versus failed (it should answer and did not). @param {string} code @returns {'unavailable' | 'failed'} */
export const inspectorProblemKind = code => code === 'INSPECTOR_UNAVAILABLE' ? 'unavailable' : 'failed';
