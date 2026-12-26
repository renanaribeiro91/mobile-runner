import { LIVE_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';

export const RUNNING_STATES = new Set([...LIVE_STATES].filter(state => !['STOPPING', 'STOP_FAILED'].includes(state)));
