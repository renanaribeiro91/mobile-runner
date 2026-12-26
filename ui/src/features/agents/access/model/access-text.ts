export const accessBadge = { ok: { text: 'Liberado', tone: 'ok' }, missing: { text: 'Falta liberar', tone: 'warn' }, unknown: { text: 'Não conferido', tone: undefined } } as const;

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
