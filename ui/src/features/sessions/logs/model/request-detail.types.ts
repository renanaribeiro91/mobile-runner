export type Body = { kind: 'empty' | 'unavailable' | 'json' | 'text' | 'binary'; announced?: number; size: number; contentType?: string; text?: string };
export type Detail = { method: string; url: string; status?: number; durationMs?: number; failed?: boolean; errorText?: string; bodiesNotStored?: string;
  requestHeaders: Record<string, string>; responseHeaders: Record<string, string>; request: Body; response: Body };
