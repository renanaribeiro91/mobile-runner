// @ts-check

/** Why the control cannot work now, as the person tells them apart: the device is not there, it is in use by something else, or it is there but refuses (permission, trust, cable, network). */
const NOT_FOUND = new Set(['DEVICE_UNREACHABLE']);
const BUSY = new Set(['DEVICE_BUSY']);
export const PROBLEM_STATES = Object.freeze(new Set(['blocked', 'notfound', 'busy']));

/** @param {string} code @returns {'notfound' | 'busy' | 'blocked'} */
export const problemState = code => NOT_FOUND.has(code) ? 'notfound' : BUSY.has(code) ? 'busy' : 'blocked';

/** What the person can do about a control state: `retry` starts the control again, `recheck` looks at the device again. */
export const controlAction = (/** @type {string} */ state) => state === 'failed' ? 'retry' : PROBLEM_STATES.has(state) ? 'recheck' : undefined;

/** Whether the device's own control shows and touches it now; the iPhone Mirroring standing in for it does not. */
export const controlReady = control => control?.state === 'ready' && control.mode !== 'mirroring';

/** Whether the control may still open: not used yet, opening, or waiting for the phone to be unlocked. */
export const controlMayOpen = control => !control || ['idle', 'preparing'].includes(control.state) || control.code === 'IOS_DEVICE_LOCKED';
