import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Circle, RotateCw } from 'lucide-react';
import { iconSize } from '../icons';
import { errorOf, messageFor } from '../../runner-error';
import { clock } from './DeviceScreen';
import { SavedNotice, useSaved, type Saved } from './saved-file';

type Page = { url: string | null; webview: boolean; canGoBack: boolean; canGoForward: boolean; note?: string };
/** Navigations come in bursts (redirects, route changes): the address is read once they settle. */
const SETTLE_MS = 120;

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
    return window.runner.invoke('session.page', { sessionId }).then(value => { if (mine === asked.current) setPage(value as Page); }, () => {});
  }, [sessionId]);
  useEffect(() => {
    void read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = window.runner.on(message => {
      if (message.event !== 'session.page' || (message.payload as { sessionId?: string } | undefined)?.sessionId !== sessionId) return;
      clearTimeout(timer); timer = setTimeout(() => void read(), SETTLE_MS);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [sessionId, read]);
  useEffect(() => { if (!editing && page?.url) setText(page.url); }, [page?.url, editing]);

  async function go(action: 'back' | 'forward' | 'reload' | 'go', url?: string) {
    setBusy(true); setProblem('');
    try { await window.runner.invoke('session.navigate', { sessionId, action, ...(url ? { url } : {}) }); setEditing(false); }
    catch (failure) { const error = errorOf(failure); setProblem(error.reason ?? messageFor(error.code)); }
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
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - since) / 1000)), 500);
    return () => clearInterval(timer);
  }, [since]);
  // Leaving the session ends its recording, keeping what was captured.
  useEffect(() => () => { if (recordingRef.current) void window.runner.invoke('session.record', { sessionId, action: 'stop' }).catch(() => {}); }, [sessionId]);
  const run = (work: () => Promise<void>) => { setBusy(true); onProblem(''); void work().catch(error => onProblem(messageFor(errorOf(error).code))).finally(() => setBusy(false)); };
  const capture = () => run(async () => { const result = await window.runner.invoke('session.capture', { sessionId }) as { file: string }; setSaved(savedAt(result.file)); });
  const toggle = () => run(async () => {
    if (since === null) { await window.runner.invoke('session.record', { sessionId, action: 'start' }); recordingRef.current = true; setElapsed(0); setSince(Date.now()); return; }
    recordingRef.current = false; setSince(null);
    const result = await window.runner.invoke('session.record', { sessionId, action: 'stop' }) as { file: string };
    setSaved(savedAt(result.file));
  });
  return <>
    <span className="device-actions">
      <button type="button" disabled={busy} onClick={capture}><Camera size={16} aria-hidden="true" />Capturar</button>
      <button type="button" aria-pressed={since !== null} disabled={busy} onClick={toggle}><Circle size={16} aria-hidden="true" />{since !== null ? `Parar gravação ${clock(elapsed)}` : 'Gravar'}</button>
    </span>
    {saved && <SavedNotice saved={saved} />}
  </>;
}
