export type KnownStep = Record<string, any>;
export type KnownPath = { name: string; steps: KnownStep[]; from?: string; savedAt: string; changed?: boolean };
export type KnownNotice = { id: string; see: string; tap: string; on: boolean };
export type KnownScreens = { paths: KnownPath[]; notices: KnownNotice[] };
