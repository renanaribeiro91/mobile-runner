import { useEffect, useRef, useState } from 'react';
import { invoke, useRunner } from '../../../shared/runner/runner';
import { errorOf, explain, messageFor } from '../../../shared/runner/runner-error';
import { startInstall } from '../../installs/model/installs';
import { parseReport } from '../model/plan-report';
import { draft } from '../model/session-choice';
import type { SessionChoice } from './use-session-choice';

type Deps = { choice: SessionChoice; allowed: boolean; request: object; install: boolean; onOpen?: (id: string) => void; onStarted?: () => void };

/** Verifies the choice and starts it. A failure is said under the button and lasts while the choice is the same. */
export function useSessionStart({ choice: { selection, dispatch, requestId, pressed }, allowed, request, install, onOpen, onStarted }: Deps) {
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const checking = useRef<number | null>(null);
  const startedId = useRef('');

  const { repositoryId, stage, platform, variant, sourceMode, ref, device } = selection;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a falha de antes vale só para a escolha em que aconteceu.
  useEffect(() => { setMessage(''); }, [repositoryId, stage, platform, variant, sourceMode, ref, device]);
  useRunner('session.changed', payload => {
    if (!startedId.current || payload?.id !== startedId.current) return;
    if (payload.state === 'FAILED') setMessage(messageFor(payload.reason || 'CORE_FAILURE'));
    if (['FAILED', 'RUNNING', 'STOPPED'].includes(payload.state ?? '')) startedId.current = '';
  });

  async function start(intent: object, planDigest: string, current: number) {
    if (inFlight.current || requestId.current !== current) return;
    inFlight.current = true;
    setStarting(true);
    setMessage('');
    try {
      const accepted = await invoke('session.start', { intent, planDigest }) as { id?: unknown; existing?: unknown } | null;
      if (typeof accepted?.id !== 'string') throw new Error('Invalid session');
      startedId.current = accepted.id;
      if (accepted.existing === true) onOpen?.(accepted.id); else onStarted?.();
      dispatch({ type: 'report', report: draft });
    } catch (error) { setMessage(messageFor(errorOf(error).code)); }
    finally { inFlight.current = false; setStarting(false); }
  }

  return {
    starting, message,
    /** Starts the install of the Branch with no session and goes on: the app stays on the device, complete, and works without the Runner. Progress and result are the operation's own, in the list. */
    async installBranch() {
      if (!allowed) return;
      setMessage('');
      try { onOpen?.((await startInstall({ intent: request })).id); }
      catch (error) { setMessage(messageFor(errorOf(error).code)); }
    },
    /** Verifies the choice; it only goes on to start when the person had already pressed Iniciar. */
    async check() {
      if (!allowed || inFlight.current || checking.current === requestId.current) return;
      const current = ++requestId.current, begin = pressed.current;
      checking.current = current;
      setMessage('');
      const payload = install ? { ...request, install: true } : request;
      dispatch({ type: 'checking' });
      try {
        const report = parseReport(await invoke('session.plan', payload));
        if (requestId.current !== current) return;
        dispatch(report ? { type: 'report', report } : { type: 'error' });
        if (report?.status === 'READY' && report.planDigest && begin) await start(payload, report.planDigest, current);
      } catch (error) {
        if (requestId.current === current) dispatch({ type: 'error', message: explain(error) });
      } finally { if (checking.current === current) checking.current = null; }
    },
  };
}
