export function automaticDevice<T extends { state: string; physical?: boolean }>(devices: T[]): T | undefined;
