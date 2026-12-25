import { pruneCache } from '../../contexts/housekeeping/application/cache-prune.mjs';
import { planSession } from '../../contexts/sessions/application/plan-session.mjs';

/** The plan as the app and the command line ask for it: below the free space a native build needs, it first frees what the Runner can rebuild. */
export const planner = (intent, options = {}) => planSession(intent, { pruneSafe: pruneCache, ...options });
