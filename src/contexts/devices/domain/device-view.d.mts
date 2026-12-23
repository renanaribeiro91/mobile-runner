export function viewOf(device: { platform: string; state: string; physical?: boolean }): { available: true } | { available: false; reason: string };
export function notReadyReason(state: string): string | undefined;
