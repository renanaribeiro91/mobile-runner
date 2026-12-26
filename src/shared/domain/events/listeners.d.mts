export function createListeners<A extends any[] = any[]>(): { add(listener: (...news: A) => unknown): () => void; tell(...news: A): void };
