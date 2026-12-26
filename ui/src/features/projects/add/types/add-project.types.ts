export type FoundApp = { name: string; kind: string; projectRoot: string; capabilities: Record<string, string> };
export type Found = { apps: FoundApp[]; issues: { code: string }[] };
export type Pending = { folder: string; found: Found };
