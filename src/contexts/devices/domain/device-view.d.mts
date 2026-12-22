export function viewOf(device: { platform: string; state: string; physical?: boolean }): { available: true } | { available: false; reason: string };
