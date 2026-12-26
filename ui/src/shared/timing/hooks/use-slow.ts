import { useEffect, useState } from 'react';

/** True once `waiting` has lasted `ms`: a tab that is still waiting for its first reading says so and offers a retry instead of an endless "Procurando". */
export function useSlow(waiting: boolean, ms = 8000, restart?: string) {
  const [slow, setSlow] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `restart` é o gatilho: cada consulta nova reinicia a espera.
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [waiting, ms, restart]);
  return slow;
}
