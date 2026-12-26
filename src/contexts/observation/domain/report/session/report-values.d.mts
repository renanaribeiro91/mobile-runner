export const tidy: (message: string) => string;
export const plain: (message: string) => string;
export const dateTime: (ts: string) => string;
export const clock: (ts: string) => string;
export function parseHttp(message: string): { method: string; status: string; path: string; query: string; ms?: string } | null;
export function jsonValue(text: string): object | undefined;
export const argsAsJson: (args: any[]) => string;
export const detailAsText: (detail?: any) => string;
