import { useEffect, useState } from 'react';

/** True once `waiting` has lasted `ms`: a tab that is still waiting for its first reading says so and offers a retry instead of an endless "Procurando". */
export function useSlow(waiting: boolean, ms = 8000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [waiting, ms]);
  return slow;
}
