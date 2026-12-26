import { useEffect, useState } from 'react';

/** A value that shows for a while and goes back to `empty` by itself: "Copiado", "Salvo em". */
export function useBrief<T>(empty: T, ms: number) {
  const [value, setValue] = useState(empty);
  useEffect(() => { if (value === empty) return; const timer = setTimeout(() => setValue(empty), ms); return () => clearTimeout(timer); }, [value, empty, ms]);
  return [value, setValue] as const;
}
