import { useEffect, useReducer } from 'react';
import { shares, watchers, setShare } from '../model/share-store';

export function useShare(sessionId: string) {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => { watchers.add(redraw); return () => { watchers.delete(redraw); }; }, []);
  const share = shares.get(sessionId) ?? { enabled: false };
  useEffect(() => {
    if (!share.expiresAt) return;
    const timer = setTimeout(() => setShare(sessionId, { enabled: false, ended: true }), new Date(share.expiresAt).getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [sessionId, share.expiresAt]);
  return share;
}
