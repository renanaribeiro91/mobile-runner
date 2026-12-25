export const PROBLEM_STATES: ReadonlySet<string>;
export function problemState(code: string): 'notfound' | 'busy' | 'blocked';
export function controlAction(state: string): 'retry' | 'recheck' | undefined;
export function controlReady(control?: { state?: string; mode?: string }): boolean;
export function controlMayOpen(control?: { state?: string; code?: string }): boolean;
