import { useEffect, type CSSProperties } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { PlatformIcon } from '../../../../shared/icons/components/PlatformIcon';
import { asSentence } from '../../../live-screen/stream/model/as-sentence';
import { LiveGuide } from '../../../live-screen/stream/components/LiveGuide';
import { RESERVE_LABEL } from '../../../live-screen/stream/constants/reserve.constants';
import { useLiveScreen } from '../../../live-screen/stream/hooks/use-live-screen';
import type { Phone, Tile } from '../types/phone.types';
import { LABELS } from '../constants/phone-tile.constants.ts';
import { connectionOf } from '../model/phone-connection';

/** One mirrored phone: its name, how it is connected and its live picture. It opens, drops and comes back without touching the one beside it. */
export function PhoneTile({ phone, keep, onTile, onRemove }: { phone: Phone; keep: boolean; onTile: (id: string, tile: Tile | null) => void; onRemove: () => void }) {
  const { canvas, holder, status, problem, waiting, guide, painted, setAttempt } = useLiveScreen({ deviceId: phone.id }, { keep });
  useEffect(() => { if (canvas.current) onTile(phone.id, { canvas: canvas.current, name: phone.name, live: status === 'live', width: painted?.width ?? 0, height: painted?.height ?? 0 }); }, [canvas, onTile, painted, phone.id, phone.name, status]);
  useEffect(() => () => onTile(phone.id, null), [onTile, phone.id]);
  const connection = connectionOf(phone);
  const shape = painted ? { aspectRatio: `${painted.width} / ${painted.height}` } : undefined;
  return <article className="mirror-slot" style={painted ? { '--ratio': painted.width / painted.height } as CSSProperties : undefined} ref={holder} aria-label={phone.name} data-testid="mirror-phone">
    <header className="mirror-name"><PlatformIcon platform={phone.platform} size={iconSize.lg} />
      <div><strong title={phone.name}>{phone.name}</strong>
        <span data-tone={status === 'live' && !guide ? 'ok' : status === 'lost' || status === 'ended' ? 'warn' : undefined}>{status === 'live' && guide ? RESERVE_LABEL : LABELS[status]}{connection && ` · ${connection}`}</span></div>
      <button type="button" className="mirror-remove" aria-label={`Remover ${phone.name}`} title="Remover da tela" onClick={onRemove}><X size={iconSize.md} aria-hidden="true" /></button></header>
    <LiveGuide guide={guide} />
    <div className="mirror-screen"><div className="device-frame" data-state={status} style={shape}>
      <canvas ref={canvas} role="img" aria-label={`Tela de ${phone.name}`} />
      {status !== 'live' && <div className="device-overlay" role="status">
        {(status === 'connecting' || status === 'lost') && <LoaderCircle className="spin" size={24} aria-hidden="true" />}
        {(status === 'connecting' || status === 'lost') && <><p>{status === 'lost' ? 'Reconectando ao celular…' : 'Abrindo a tela do celular…'}</p>{waiting && <p>{asSentence(waiting)}</p>}</>}
        {status === 'unsupported' && <p>Este computador não conseguiu mostrar o vídeo do celular.</p>}
        {status === 'ended' && <><p>{problem}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Tentar de novo</button></>}
      </div>}
    </div></div>
  </article>;
}
