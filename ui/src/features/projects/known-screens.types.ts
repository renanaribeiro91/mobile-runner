export type KnownPath = { name: string; steps: object[]; from?: string; changed?: boolean };
export type KnownNotice = { id: string; see: string; tap: string; on: boolean };
export type KnownScreens = { paths: KnownPath[]; notices: KnownNotice[] };
