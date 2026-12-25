import { invoke } from '../../../../shared/runner/runner';
import { useEffect, useReducer, useState } from 'react';
import { Share2 } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { errorOf, messageFor } from '../../../../shared/runner/runner-error';

type Share = { enabled: boolean; url?: string; qr?: { svg: string }; expiresAt?: string; ended?: boolean; error?: string };

/** What each session shares while the link is valid: switching sessions and coming back shows it as it was. */
const shares = new Map<string, Share>();
const watchers = new Set<() => void>();
const setShare = (sessionId: string, next: Share) => { shares.set(sessionId, next); for (const watcher of watchers) watcher(); };
export const forgetShare = (sessionId: string) => { shares.delete(sessionId); };
export const isSharing = (sessionId: string) => shares.get(sessionId)?.enabled === true;

function useShare(sessionId: string) {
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

/** Opt-in LAN sharing of one running web session: the control sits with the session actions. */
export function ShareButton({ sessionId }: { sessionId: string }) {
  const [busy, setBusy] = useState(false);
  const share = useShare(sessionId);

  async function toggle() {
    setBusy(true);
    try { setShare(sessionId, await invoke('session.share', { sessionId, enabled: !share.enabled }) as Share); }
    catch (failure) {
      const { code, reason } = errorOf(failure);
      setShare(sessionId, { ...share, error: reason ?? messageFor(code) });
    }
    finally { setBusy(false); }
  }

  return <>
    <button type="button" disabled={busy} data-testid="session-share" title={share.enabled ? 'Link temporário para a mesma rede. Quem tiver o link acessa esta sessão; pare o compartilhamento para revogar.' : 'Cria um link temporário para abrir esta sessão em outro aparelho, na mesma rede.'} onClick={() => { void toggle(); }}>
      <Share2 size={iconSize.md} aria-hidden="true" />{share.enabled ? 'Parar compartilhamento' : 'Compartilhar na rede local'}
    </button>
  </>;
}

/** The temporary link and its QR code while the share is on; what the link needs and until when. */
export function ShareDetails({ sessionId }: { sessionId: string }) {
  const share = useShare(sessionId);
  if (share.error) return <p role="alert">{share.error}</p>;
  if (share.ended) return <p className="hint" role="status" data-testid="share-ended">Compartilhamento encerrado.</p>;
  if (!share.enabled || !share.url || !share.qr) return null;
  const until = share.expiresAt && new Date(share.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return <div className="share">
    <p data-testid="share-text">O celular precisa estar no mesmo Wi-Fi. Vale até {until}.</p>
    <p><a href={share.url} target="_blank" rel="noreferrer">Abrir link</a></p>
    <img alt="QR code do link temporário" width={160} height={160} src={`data:image/svg+xml;utf8,${encodeURIComponent(share.qr.svg)}`} />
  </div>;
}
