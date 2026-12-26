import { useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCw } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { useAppPage } from '../hooks/use-app-page';
import { WebMedia } from './WebMedia';

/** The address bar above the app's screen: Back, Forward and Reload on the page's own history, and the app's current address, which follows the app and can be typed over. */
export function NavigationBar({ sessionId, web = false }: { sessionId: string; web?: boolean }) {
  const { page, busy, problem, setProblem, navigate } = useAppPage(sessionId);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const address = !editing && page?.url ? page.url : text;
  async function go(action: Parameters<typeof navigate>[0], url?: string) { if (await navigate(action, url)) setEditing(false); }
  const isPage = page?.webview === true;
  return <div className="viewport-bar nav-bar" role="toolbar" aria-label="Navegação do app" data-testid="navigation-bar">
    <button type="button" className="ghost" aria-label="Voltar" title={page?.canGoBack ? 'Voltar' : page?.note ?? 'Não há página anterior.'} disabled={busy || !page?.canGoBack} onClick={() => void go('back')}><ArrowLeft size={iconSize.md} aria-hidden="true" /></button>
    <button type="button" className="ghost" aria-label="Avançar" title={page?.canGoForward ? 'Avançar' : isPage ? 'Não há página seguinte.' : 'Esta tela não é uma página: só Voltar vale aqui.'} disabled={busy || !page?.canGoForward} onClick={() => void go('forward')}><ArrowRight size={iconSize.md} aria-hidden="true" /></button>
    <button type="button" className="ghost" aria-label="Recarregar" title={isPage ? 'Recarregar' : 'Esta tela não é uma página: não há o que recarregar.'} disabled={busy || !isPage} onClick={() => void go('reload')}><RotateCw size={iconSize.md} aria-hidden="true" /></button>
    <form className="nav-url" onSubmit={event => { event.preventDefault(); if (address.trim()) void go('go', address.trim()); }}>
      <input type="text" aria-label="Endereço do app" spellCheck={false} autoComplete="off" placeholder="https:// ou o esquema do app" value={address}
        onFocus={() => { setText(address); setEditing(true); }} onBlur={() => setEditing(false)} onChange={event => { setText(event.target.value); setEditing(true); }} />
    </form>
    {web && <WebMedia sessionId={sessionId} onProblem={setProblem} />}
    {problem && <span className="viewport-error" role="alert">{problem}</span>}
  </div>;
}
