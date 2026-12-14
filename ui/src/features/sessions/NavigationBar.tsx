import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCw } from 'lucide-react';
import { iconSize } from '../icons';
import { errorOf, messageFor } from '../../runner-error';

type Page = { url: string | null; webview: boolean; canGoBack: boolean; canGoForward: boolean; note?: string };
/** Navigations come in bursts (redirects, route changes): the address is read once they settle. */
const SETTLE_MS = 120;

/** The address bar above the app's screen: Back, Forward and Reload on the page's own history, and the app's current address, which follows the app and can be typed over. */
export function NavigationBar({ sessionId }: { sessionId: string }) {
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
    {problem && <span className="viewport-error" role="alert">{problem}</span>}
  </div>;
}
