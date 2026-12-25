import { asSentence } from '../../../live-screen/model/as-sentence';
import type { ScreenStatus } from '../../../live-screen/hooks/use-live-screen';

type Props = { status: ScreenStatus; waiting: string; problem: string; onReconnect: () => void };

/** What the device area says while there is no picture. */
export function ScreenOverlay({ status, waiting, problem, onReconnect }: Props) {
  if (status === 'live') return null;
  return <div className="device-overlay">
    {(status === 'connecting' || status === 'lost') && <><p>Abrindo a tela do aparelho…</p>{waiting && <p>{asSentence(waiting)}</p>}</>}
    {status === 'unsupported' && <p>Não foi possível mostrar a tela aqui. O app continua rodando no aparelho.</p>}
    {status === 'ended' && <><p>{problem}</p><button type="button" onClick={onReconnect}>Reconectar</button></>}
  </div>;
}
