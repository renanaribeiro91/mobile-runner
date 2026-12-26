import { OBSERVE_SCRIPT_PATH } from '../../../../../device-route/domain/observed-page.constants.mjs';

// The Runner's own console wrapper is never where the app logged: its frame is left out so the stack starts at the app's code.
export const framesOf = (trace, lineBase = 0) => (trace?.callFrames ?? []).filter(frame => !String(frame.url ?? '').endsWith(OBSERVE_SCRIPT_PATH)).map(frame => ({ function: frame.functionName ?? '', url: frame.url ?? '', line: frame.lineNumber + lineBase, column: frame.columnNumber + lineBase }));
