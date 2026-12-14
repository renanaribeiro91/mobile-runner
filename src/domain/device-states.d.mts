export const CONTROL_PREPARE_MS: number;
export const PROBLEM_STATES: ReadonlySet<string>;
export function problemState(code: string): 'notfound' | 'busy' | 'blocked';
export function controlAction(state: string): 'retry' | 'recheck' | undefined;
