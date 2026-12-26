import { useShare } from '../hooks/use-share';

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
