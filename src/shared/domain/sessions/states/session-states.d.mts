type Shape = { state?: string; reason?: string; ownsProcesses?: boolean };
export function isRunning(session: { state?: string } | null | undefined): boolean;
export function isUncertain(session: Shape): boolean;
export function hasEnded(session: Shape): boolean;
export function holdsCleaning(session: Shape): boolean;
export const mainStatus: Readonly<Record<string, [string, string | undefined]>>;
export function stateLabel(state: string): string;
