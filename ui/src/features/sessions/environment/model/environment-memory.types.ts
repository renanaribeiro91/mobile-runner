export type Changes = Record<string, { via: string | null; reason?: string; degraded?: boolean }>;
export type Platform = 'web' | 'android' | 'ios';
export type Place = { latitude: string; longitude: string };
