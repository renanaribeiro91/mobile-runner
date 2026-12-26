import { KEY } from '../constants/record-steps.constants.ts';

/** Whether a video is saved with its step by step: on until the person turns it off, and remembered. */
export const stepsWanted = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
