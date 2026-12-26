// @ts-check
/** The page announces the scripts it already has right after the debugger is enabled. */
export const SCRIPTS_ARRIVE_MS = 300;
export const PAUSE_MS = 3000;
export const STEP_MS = 2000;
export const RESUME_MS = 500;
export const MAX_SOURCE = 200_000;
export const STEPS = Object.freeze({ resume: 'Debugger.resume', step_over: 'Debugger.stepOver', step_into: 'Debugger.stepInto', step_out: 'Debugger.stepOut' });
