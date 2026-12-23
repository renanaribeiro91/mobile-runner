import type { ScreenStatus } from '../live-screen/use-live-screen';

type Props = { status: ScreenStatus; waiting: string; offText: string; problem: string; onReconnect: () => void };

/** What the device area says while there is no picture. */
export function ScreenOverlay({ status, waiting, offText, problem, onReconnect }: Props) {
  if (status === 'live') return null;
  return <div className="device-overlay">
    {status === 'connecting' && <p>{waiting ? `Preparando a tela: ${waiting}.` : 'Abrindo a tela do aparelho…'}</p>}
    {status === 'lost' && <><p>Sem imagem agora. Ela volta sozinha.</p>{waiting && <p>{waiting}</p>}</>}
    {status === 'off' && <p>{offText}</p>}
    {status === 'unsupported' && <p>Não foi possível mostrar a tela aqui. O app continua rodando no aparelho.</p>}
    {status === 'ended' && <><p>{problem}</p><button type="button" onClick={onReconnect}>Reconectar</button></>}
  </div>;
}
