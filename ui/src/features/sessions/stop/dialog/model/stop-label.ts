/** The confirm button says what it will stop: the session alone, or how many together. */
export const stopLabel = (label: string, count: number) => count > 1 ? `Parar ${count} sessões` : `Parar ${label}`;
