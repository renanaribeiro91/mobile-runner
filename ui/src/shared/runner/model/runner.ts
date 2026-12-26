import type { RunnerEvent, Listener } from '../types/runner.types';

declare global { interface Window { runner: { pathOf?(file: File): string; invoke(channel: string, payload: object): Promise<unknown>; on(callback: (event: RunnerEvent) => void): () => void } } }

/** Asks the Runner for something: the only way a screen reaches it. A failure is read by `errorOf`. */
export const invoke = (channel: string, payload: object) => window.runner.invoke(channel, payload);

/** The same, for an answer whose shape is known. */
export const ask = <T>(channel: string, payload: object = {}) => invoke(channel, payload) as Promise<T>;

/** Where a file the person dropped lives; undefined outside the app's window. */
export const pathOf = (file: File) => window.runner.pathOf?.(file);

const matches = (wanted: string, event: string) => wanted.endsWith('.*') ? event.startsWith(wanted.slice(0, -1)) : wanted === event;

/** Hears what the Runner says on its own: one event, several, or a whole subject (`session.*`). @returns the way to stop hearing */
export function onRunner(events: string | readonly string[], listener: Listener): () => void {
  const wanted = typeof events === 'string' ? [events] : events;
  return window.runner.on(({ event, payload }) => { if (event && wanted.some(item => matches(item, event))) listener(payload, event); });
}
