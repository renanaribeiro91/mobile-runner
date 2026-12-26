import { stepsScript } from '../../../src/contexts/observation/infrastructure/capture/page/steps/page-steps.mjs';
import { STEP_BINDING } from '../../../src/contexts/observation/infrastructure/capture/page/steps/page-steps.constants.mjs';

export const STEPS = stepsScript(`if (window.top === window) window.${STEP_BINDING}(JSON.stringify(step));`);
/** Longest the store hook may hold the app's page back: past it the app opens without the Store tab rather than not at all. */
export const HOOK_WAIT_MS = 3000;
/** A debugger that could not be attached again (the page was mid-swap) is tried again until it works or the window closes. */
export const RETRY_MS = 500;
export const RETRIES = 20;
