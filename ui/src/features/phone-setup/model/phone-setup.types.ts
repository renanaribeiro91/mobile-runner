export type Platform = 'android' | 'ios';
export type Listed = { id: string; name: string; state: string; view?: { available: boolean; reason?: string } };
