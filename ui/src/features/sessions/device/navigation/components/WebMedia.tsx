import { ask, invoke } from '../../../../../shared/runner/model/runner';
import { useEffect, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { MediaTools } from '../../capture/components/MediaTools';
import { SavedNotice } from '../../../../../shared/saved-file/components/SavedNotice';
import { useSaved } from '../../../../../shared/saved-file/hooks/use-saved';
import { stepsWanted } from '../../capture/model/record-steps';
import { savedAt } from '../model/saved-path';

/** Capturar and Gravar for a browser session: the core saves the page's picture and the video of the session's own window. */
export function WebMedia({ sessionId, onProblem }: { sessionId: string; onProblem: (text: string) => void }) {
  const [saved, setSaved] = useSaved();
  const [since, setSince] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const recordingRef = useRef(false);
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => { if (!document.hidden) setElapsed(Math.floor((Date.now() - since) / 1000)); }, 500);
    return () => clearInterval(timer);
  }, [since]);
  // Leaving the session ends its recording, keeping what was captured.
  useEffect(() => () => { if (recordingRef.current) void invoke('session.record', { sessionId, action: 'stop' }).catch(() => {}); }, [sessionId]);
  const run = (work: () => Promise<void>) => { setBusy(true); onProblem(''); void work().catch(error => onProblem(explain(error))).finally(() => setBusy(false)); };
  const capture = () => run(async () => { const result = await ask<{ file: string }>('session.capture', { sessionId }); setSaved(savedAt(result.file)); });
  const toggle = () => run(async () => {
    if (since === null) { await invoke('session.record', { sessionId, action: 'start', steps: stepsWanted() }); recordingRef.current = true; setElapsed(0); setSince(Date.now()); return; }
    recordingRef.current = false; setSince(null);
    const result = await ask<{ file: string; steps?: string }>('session.record', { sessionId, action: 'stop' });
    setSaved({ ...savedAt(result.file), ...(result.steps ? { steps: savedAt(result.steps).name } : {}) });
  });
  return <>
    <Tooltip.Provider><MediaTools canCapture={!busy} onCapture={capture} canRecord={!busy} recording={since !== null} elapsed={elapsed} onToggle={toggle} /></Tooltip.Provider>
    {saved && <SavedNotice saved={saved} />}
  </>;
}
