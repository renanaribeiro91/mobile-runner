// @ts-check
/** Why the control cannot work now, as the person tells them apart: the device is not there, it is in use by something else, or it is there but refuses (permission, trust, cable, network). */
export const NOT_FOUND = new Set(['DEVICE_UNREACHABLE']);
export const BUSY = new Set(['DEVICE_BUSY']);
export const PROBLEM_STATES = Object.freeze(new Set(['blocked', 'notfound', 'busy']));
