export const POLL_BASE_MS: number;
export const POLL_MAX_MS: number;
export function nextPollDelay(current: number, answered: boolean): number;
