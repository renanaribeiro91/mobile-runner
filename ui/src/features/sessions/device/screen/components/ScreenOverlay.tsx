import { asSentence } from '../../../../live-screen/stream/model/as-sentence';
import { LiveGuide } from '../../../../live-screen/stream/components/LiveGuide';
import type { Props } from '../types/screen-overlay.types';

/** What the device area says while there is no picture. */
export function ScreenOverlay({ guide, status, waiting, problem, onReconnect }: Props) {
  if (guide) return <div className="device-overlay" data-guide role="status"><LiveGuide guide={guide} /></div>;
  if (status === 'live') return null;
  return <div className="device-overlay">
    {(status === 'connecting' || status === 'lost') && <><p>{status === 'lost' ? 'Reconectando ao aparelho…' : 'Abrindo a tela do aparelho…'}</p>{waiting && <p>{asSentence(waiting)}</p>}</>}
    {status === 'unsupported' && <p>Não foi possível mostrar a tela aqui. O app continua rodando no aparelho.</p>}
    {status === 'ended' && <><p>{problem}</p><button type="button" onClick={onReconnect}>Reconectar</button></>}
  </div>;
}
