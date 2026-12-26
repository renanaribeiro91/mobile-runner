type StageSpec = { angularConfiguration: string | null };
export type Manifest = { id: string; kind?: string; displayName: string; angularProject?: string; stages: Record<string, StageSpec>; variants: string[]; platforms: Record<string, object | null> };
export type Repository = { id: string; checkoutPath: string; manifest: Manifest };
export type BrokenRepository = { id: string; checkoutPath: string; problem: string };
