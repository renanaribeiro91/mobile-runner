import { useEffect, useState, type CSSProperties } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { iconSize, PlatformIcon } from '../icons';
import { useLiveScreen, type ScreenStatus } from '../live-screen/use-live-screen';
import type { Phone, Tile } from './phone.types';

export const connectionOf = (phone: Phone) => phone.connection === 'usb' ? 'USB' : phone.connection === 'wifi' ? 'Wi-Fi' : '';
const LABELS: Record<ScreenStatus, string> = { connecting: 'Abrindo', live: 'Ao vivo', lost: 'Reconectando', off: 'Sem imagem', ended: 'Parou', unsupported: 'Sem vídeo' };

/** One mirrored phone: its name, how it is connected and its live picture. It opens, drops and comes back without touching the one beside it. */
export function PhoneTile({ phone, keep, onTile, onRemove }: { phone: Phone; keep: boolean; onTile: (id: string, tile: Tile | null) => void; onRemove: () => void }) {
  const [automator, setAutomator] = useState(false);
  const { canvas, holder, status, problem, waiting, offText, painted, setAttempt } = useLiveScreen({ deviceId: phone.id }, { keep, automator });
  useEffect(() => { if (canvas.current) onTile(phone.id, { canvas: canvas.current, name: phone.name, live: status === 'live', width: painted?.width ?? 0, height: painted?.height ?? 0 }); }, [canvas, onTile, painted, phone.id, phone.name, status]);
  useEffect(() => () => onTile(phone.id, null), [onTile, phone.id]);
  const connection = connectionOf(phone);
  const shape = painted ? { aspectRatio: `${painted.width} / ${painted.height}` } : undefined;
  return <article className="mirror-slot" style={painted ? { '--ratio': painted.width / painted.height } as CSSProperties : undefined} ref={holder} aria-label={phone.name} data-testid="mirror-phone">
    <header className="mirror-name"><PlatformIcon platform={phone.platform} size={iconSize.lg} />
      <div><strong title={phone.name}>{phone.name}</strong>
        <span data-tone={status === 'live' ? 'ok' : status === 'lost' || status === 'ended' ? 'warn' : undefined}>{LABELS[status]}{connection && ` · ${connection}`}</span></div>
      <button type="button" className="mirror-remove" aria-label={`Remover ${phone.name}`} title="Remover da tela" onClick={onRemove}><X size={iconSize.md} aria-hidden="true" /></button></header>
    <div className="mirror-screen"><div className="device-frame" data-state={status} style={shape}>
      <canvas ref={canvas} role="img" aria-label={`Tela de ${phone.name}`} />
      {status !== 'live' && <div className="device-overlay" role="status">
        {(status === 'connecting' || status === 'lost') && <LoaderCircle className="spin" size={24} aria-hidden="true" />}
        {status === 'connecting' && <p>{waiting ? `Preparando a tela: ${waiting}.` : 'Abrindo a tela do celular…'}</p>}
        {status === 'lost' && <><p>Conexão perdida. A imagem volta sozinha.</p>{waiting && <p>{waiting}</p>}</>}
        {status === 'off' && <><p>{offText}</p><button type="button" onClick={() => setAutomator(true)}>Abrir automatizador</button></>}
        {status === 'unsupported' && <p>Este computador não conseguiu mostrar o vídeo do celular.</p>}
        {status === 'ended' && <><p>{problem}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Tentar de novo</button></>}
      </div>}
    </div></div>
  </article>;
}
