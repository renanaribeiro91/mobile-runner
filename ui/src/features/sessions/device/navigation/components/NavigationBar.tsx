import { invoke, onRunner } from '../../../../../shared/runner/model/runner';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { ArrowLeft, ArrowRight, RotateCw } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { MediaTools } from '../../capture/components/MediaTools';
import { SavedNotice, useSaved } from '../../../../../shared/saved-file/components/saved-file';
import type { Saved } from '../../../../../shared/saved-file/types/saved-file.types';
import { stepsWanted } from '../../capture/model/record-steps';
import { SETTLE_MS } from '../constants/navigation-bar.constants.ts';
import type { Page } from '../types/navigation-bar.types';

/** The address bar above the app's screen: Back, Forward and Reload on the page's own history, and the app's current address, which follows the app and can be typed over. */
export function NavigationBar({ sessionId, web = false }: { sessionId: string; web?: boolean }) {
  const [page, setPage] = useState<Page | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const read = useCallback(() => {
    const mine = ++asked.current;
    return invoke('session.page', { sessionId }).then(value => { if (mine === asked.current) setPage(value as Page); }, () => {});
  }, [sessionId]);
  useEffect(() => {
    void read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onRunner('session.page', payload => {
      if ((payload as { sessionId?: string } | undefined)?.sessionId !== sessionId) return;
      clearTimeout(timer); timer = setTimeout(() => void read(), SETTLE_MS);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [sessionId, read]);
  useEffect(() => { if (!editing && page?.url) setText(page.url); }, [page?.url, editing]);

  async function go(action: 'back' | 'forward' | 'reload' | 'go', url?: string) {
    setBusy(true); setProblem('');
    try { await invoke('session.navigate', { sessionId, action, ...(url ? { url } : {}) }); setEditing(false); }
    catch (failure) { setProblem(explain(failure)); }
    finally { setBusy(false); void read(); }
  }
  const isPage = page?.webview === true;
  return <div className="viewport-bar nav-bar" role="toolbar" aria-label="Navegação do app" data-testid="navigation-bar">
    <button type="button" className="ghost" aria-label="Voltar" title={page?.canGoBack ? 'Voltar' : page?.note ?? 'Não há página anterior.'} disabled={busy || !page?.canGoBack} onClick={() => void go('back')}><ArrowLeft size={iconSize.md} aria-hidden="true" /></button>
    <button type="button" className="ghost" aria-label="Avançar" title={page?.canGoForward ? 'Avançar' : isPage ? 'Não há página seguinte.' : 'Esta tela não é uma página: só Voltar vale aqui.'} disabled={busy || !page?.canGoForward} onClick={() => void go('forward')}><ArrowRight size={iconSize.md} aria-hidden="true" /></button>
    <button type="button" className="ghost" aria-label="Recarregar" title={isPage ? 'Recarregar' : 'Esta tela não é uma página: não há o que recarregar.'} disabled={busy || !isPage} onClick={() => void go('reload')}><RotateCw size={iconSize.md} aria-hidden="true" /></button>
    <form className="nav-url" onSubmit={event => { event.preventDefault(); if (text.trim()) void go('go', text.trim()); }}>
      <input type="text" aria-label="Endereço do app" spellCheck={false} autoComplete="off" placeholder="https:// ou o esquema do app" value={text}
        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={event => setText(event.target.value)} />
    </form>
    {web && <WebMedia sessionId={sessionId} onProblem={setProblem} />}
    {problem && <span className="viewport-error" role="alert">{problem}</span>}
  </div>;
}

const savedAt = (file: string): Saved => { const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')); return { name: file.slice(cut + 1), folder: file.slice(0, cut), file }; };

/** Capturar and Gravar for a browser session: the core saves the page's picture and the video of the session's own window. */
function WebMedia({ sessionId, onProblem }: { sessionId: string; onProblem: (text: string) => void }) {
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
  const capture = () => run(async () => { const result = await invoke('session.capture', { sessionId }) as { file: string }; setSaved(savedAt(result.file)); });
  const toggle = () => run(async () => {
    if (since === null) { await invoke('session.record', { sessionId, action: 'start', steps: stepsWanted() }); recordingRef.current = true; setElapsed(0); setSince(Date.now()); return; }
    recordingRef.current = false; setSince(null);
    const result = await invoke('session.record', { sessionId, action: 'stop' }) as { file: string; steps?: string };
    setSaved({ ...savedAt(result.file), ...(result.steps ? { steps: savedAt(result.steps).name } : {}) });
  });
  return <>
    <Tooltip.Provider><MediaTools canCapture={!busy} onCapture={capture} canRecord={!busy} recording={since !== null} elapsed={elapsed} onToggle={toggle} /></Tooltip.Provider>
    {saved && <SavedNotice saved={saved} />}
  </>;
}
