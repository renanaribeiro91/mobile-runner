import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { useRunner } from '../../../../../shared/runner/hooks/use-runner';
import { problemOf } from '../../../workspace/tabs/model/tab-problem';
import type { TabProblem } from '../../../workspace/tabs/types/tab-notice.types';

/** The address of the session's inspector while it is open: asked on opening and again when the app's page comes back; paused while it is not in front. */
export function useInspectorAddress(sessionId: string, active: boolean) {
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [restarting, setRestarting] = useState(false);
  // Answers can come back out of order: only the latest ask sets the address.
  const asked = useRef(0);
  const connect = useCallback(() => {
    const mine = ++asked.current;
    setConnecting(true); setProblem(null);
    return invoke('inspector.open', { sessionId }).then(result => {
      if (mine !== asked.current) return;
      const { url } = result as { url?: unknown };
      if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) throw new Error('Invalid inspector address');
      setAddress(url);
    }, failure => { if (mine === asked.current) setProblem(problemOf(failure)); }).finally(() => { if (mine === asked.current) setConnecting(false); });
  }, [sessionId]);

  // The app dropped the page the inspector reads (it restarted or reloaded): say so, and open a fresh inspector as soon as the page is back.
  useRunner('inspector.state', payload => {
    const { sessionId: id, state } = (payload ?? {}) as { sessionId?: string; state?: string };
    if (id !== sessionId) return;
    if (state === 'restarting') { setRestarting(true); setAddress(''); }
    else if (state === 'ready') { setRestarting(false); void connect(); }
  });

  const wasActive = useRef(true);
  useEffect(() => {
    if (active === wasActive.current) return;
    wasActive.current = active;
    void invoke('inspector.pause', { sessionId, paused: !active }).catch(() => {});
  }, [active, sessionId]);
  useEffect(() => {
    void connect();
    return () => { void invoke('inspector.close', { sessionId }).catch(() => {}); };
  }, [connect, sessionId]);
  return { address, problem, connecting, restarting, connect };
}
