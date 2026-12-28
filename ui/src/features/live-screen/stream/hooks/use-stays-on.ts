import { useEffect, useState } from 'react';

/** Goes on at once and off only after `awayMs`: what is slow to bring back survives a short leave. */
export function useStaysOn(on: boolean, awayMs: number) {
  const [stays, setStays] = useState(on);
  useEffect(() => {
    if (on) { setStays(true); return; }
    const away = setTimeout(() => setStays(false), awayMs);
    return () => clearTimeout(away);
  }, [on, awayMs]);
  return on || stays;
}
