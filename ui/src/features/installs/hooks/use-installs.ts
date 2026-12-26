import { useEffect, useSyncExternalStore } from 'react';
import { currentInstalls, followInstalls, watchInstalls } from '../model/installs';

/** The installs of the Runner, kept current. */
export function useInstalls() {
  useEffect(followInstalls, []);
  return useSyncExternalStore(watchInstalls, currentInstalls);
}
