export const NONE: ReadonlySet<string> = new Set();
export const toggled = (set: ReadonlySet<string>, value: string) => { const next = new Set(set); if (!next.delete(value)) next.add(value); return next; };
