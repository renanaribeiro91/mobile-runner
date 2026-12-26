import { useEffect, useRef } from 'react';
import type { Listener } from '../types/runner.types';
import { onRunner } from '../model/runner';

/** Hears while the component is on screen, always with its latest values. */
export function useRunner(events: string | readonly string[], listener: Listener) {
  const latest = useRef(listener);
  useEffect(() => { latest.current = listener; });
  const key = typeof events === 'string' ? events : events.join(' ');
  useEffect(() => onRunner(key.split(' '), (payload, event) => latest.current(payload, event)), [key]);
}
