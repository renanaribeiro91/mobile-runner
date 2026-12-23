import { useEffect, useRef } from 'react';

export type RunnerEvent = { event?: string; payload?: { id?: string; sessionId?: string; version?: string; status?: string; state?: string; reason?: string; step?: string; receivedBytes?: number; totalBytes?: number; code?: string; installedVersion?: string } };
declare global { interface Window { runner: { pathOf?(file: File): string; invoke(channel: string, payload: object): Promise<unknown>; on(callback: (event: RunnerEvent) => void): () => void } } }

export type Payload = RunnerEvent['payload'];
type Listener = (payload: Payload, event: string) => void;

/** Asks the Runner for something: the only way a screen reaches it. A failure is read by `errorOf`. */
export const invoke = (channel: string, payload: object) => window.runner.invoke(channel, payload);

/** Where a file the person dropped lives; undefined outside the app's window. */
export const pathOf = (file: File) => window.runner.pathOf?.(file);

const matches = (wanted: string, event: string) => wanted.endsWith('.*') ? event.startsWith(wanted.slice(0, -1)) : wanted === event;

/** Hears what the Runner says on its own: one event, several, or a whole subject (`session.*`). @returns the way to stop hearing */
export function onRunner(events: string | readonly string[], listener: Listener): () => void {
  const wanted = typeof events === 'string' ? [events] : events;
  return window.runner.on(({ event, payload }) => { if (event && wanted.some(item => matches(item, event))) listener(payload, event); });
}

/** Hears while the component is on screen, always with its latest values. */
export function useRunner(events: string | readonly string[], listener: Listener) {
  const latest = useRef(listener);
  useEffect(() => { latest.current = listener; });
  const key = typeof events === 'string' ? events : events.join(' ');
  useEffect(() => onRunner(key.split(' '), (payload, event) => latest.current(payload, event)), [key]);
}
