import { useEffect, useState } from 'react';

/** Only the phones on the screen, until Esc or until there is no phone left to present. */
export function usePresenting(empty: boolean) {
  const [presenting, setPresenting] = useState(false);
  if (empty && presenting) setPresenting(false);
  useEffect(() => {
    if (!presenting) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') setPresenting(false); };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [presenting]);
  return { presenting, present: () => setPresenting(true), leave: () => setPresenting(false) };
}
