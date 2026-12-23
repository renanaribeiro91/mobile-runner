export type AccessItem = { id: string; title: string; purpose: string; detail?: string; state: 'ok' | 'missing' | 'unknown'; where: string; action?: string; steps?: string[]; url?: string };
export type AccessGroup = { id: string; name: string; items: AccessItem[] };
export type GrantFailure = { id: string; message: string };
