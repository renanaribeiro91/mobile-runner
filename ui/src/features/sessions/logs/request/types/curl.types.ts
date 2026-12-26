export type CurlRequest = { method: string; url: string; requestHeaders: Record<string, string>; request: { kind: string; size: number; text?: string } };
