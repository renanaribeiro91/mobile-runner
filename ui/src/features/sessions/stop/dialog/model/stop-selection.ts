export const NONE: ReadonlySet<string> = new Set();
export const withItem = (current: ReadonlySet<string>, id: string, on: boolean) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; };
