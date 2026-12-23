import { useEffect, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { iconSize } from '../icons';
import { useLiveScreen, type ScreenStatus } from '../live-screen/use-live-screen';
import type { Phone, Tile } from './phone.types';

export const connectionOf = (phone: Phone) => phone.connection === 'usb' ? 'USB' : phone.connection === 'wifi' ? 'Wi-Fi' : '';
const LABELS: Record<ScreenStatus, string> = { connecting: 'Abrindo', live: 'Ao vivo', lost: 'Reconectando', off: 'Sem imagem', ended: 'Parou', unsupported: 'Sem vídeo' };

/** One mirrored phone: its name, how it is connected and its live picture. It opens, drops and comes back without touching the one beside it. */
export function PhoneTile({ phone, keep, onTile, onRemove }: { phone: Phone; keep: boolean; onTile: (id: string, tile: Tile | null) => void; onRemove: () => void }) {
  const { canvas, holder, status, problem, waiting, painted, setAttempt } = useLiveScreen({ deviceId: phone.id }, { keep });
  useEffect(() => { if (canvas.current) onTile(phone.id, { canvas: canvas.current, name: phone.name, live: status === 'live', width: painted?.width ?? 0, height: painted?.height ?? 0 }); }, [canvas, onTile, painted, phone.id, phone.name, status]);
  useEffect(() => () => onTile(phone.id, null), [onTile, phone.id]);
  const connection = connectionOf(phone);
  return <article className="mirror-slot" ref={holder} aria-label={phone.name} data-testid="mirror-phone">
    <header className="mirror-name"><strong title={phone.name}>{phone.name}</strong>
      <span className="badge" data-tone={status === 'live' ? 'ok' : status === 'lost' || status === 'ended' ? 'warn' : undefined}>{LABELS[status]}{connection && ` · ${connection}`}</span></header>
    <div className="mirror-screen"><div className="device-frame" data-state={status} style={painted ? { aspectRatio: `${painted.width} / ${painted.height}`, '--ratio': painted.width / painted.height } as CSSProperties : undefined}>
      <canvas ref={canvas} role="img" aria-label={`Tela de ${phone.name}`} />
      {status !== 'live' && <div className="device-overlay" role="status">
        {status === 'connecting' && <p>{waiting ? `Preparando a tela: ${waiting}.` : 'Abrindo a tela do celular…'}</p>}
        {status === 'lost' && <><p>Conexão perdida. A imagem volta sozinha.</p>{waiting && <p>{waiting}</p>}</>}
        {status === 'unsupported' && <p>Este computador não conseguiu mostrar o vídeo do celular.</p>}
        {status === 'ended' && <><p>{problem}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Tentar de novo</button></>}
      </div>}
    </div></div>
    <button type="button" className="mirror-remove" onClick={onRemove}><X size={iconSize.sm} aria-hidden="true" />Remover</button>
  </article>;
}
