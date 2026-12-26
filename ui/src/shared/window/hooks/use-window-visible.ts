import { useEffect, useState } from 'react';

/** Whether the person can see the window: what is hidden is not read, streamed or painted. */
export function useWindowVisible() {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  return visible;
}
