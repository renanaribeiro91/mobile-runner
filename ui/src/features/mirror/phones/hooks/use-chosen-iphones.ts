import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { useRunner } from '../../../../shared/runner/hooks/use-runner';

/** The iPhones that picked this computer in their own Screen Mirroring. While `expecting`, `onChosen` hears each one the moment it does; one that was taken off the screen stays off. */
export function useChosenIphones(expecting: boolean, onChosen: (id: string) => void) {
  const [chosen, setChosen] = useState<string[]>([]);
  const now = useRef(chosen);
  useEffect(() => {
    if (!expecting) return;
    void invoke('mirror.expect', { on: true }).catch(() => {});
    return () => { void invoke('mirror.expect', { on: false }).catch(() => {}); };
  }, [expecting]);
  useRunner('mirror.chosen', payload => {
    const { deviceId, on } = payload as { deviceId: string; on: boolean };
    if (now.current.includes(deviceId) === on) return;
    now.current = on ? [...now.current, deviceId] : now.current.filter(id => id !== deviceId);
    setChosen(now.current);
    if (on) onChosen(deviceId);
  });
  return chosen;
}
