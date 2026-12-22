export const LIVE_STATES: ReadonlySet<string>;
export const TERMINAL_STATES: ReadonlySet<string>;
export const UNCERTAIN_REASONS: ReadonlySet<string>;
type Shape = { state?: string; reason?: string; ownsProcesses?: boolean };
export function isUncertain(session: Shape): boolean;
export function hasEnded(session: Shape): boolean;
export function holdsCleaning(session: Shape): boolean;
export const mainStatus: Readonly<Record<string, [string, string | undefined]>>;
export function stateLabel(state: string): string;
