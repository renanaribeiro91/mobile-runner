import { ArrowLeftRight, Camera, Circle, MonitorPlay } from 'lucide-react';
import { iconSize } from '../../../shared/components/icons';
import { clock } from '../../sessions/shared/model/elapsed';

type Props = { several: boolean; liveCount: number; recording: boolean; elapsed: number; onSwap: () => void; onCapture: () => void; onRecord: () => void; onPresent: () => void };

export function MirrorActions({ several, liveCount, recording, elapsed, onSwap, onCapture, onRecord, onPresent }: Props) {
  return <div className="mirror-actions" role="toolbar" aria-label="Ações do espelhamento">
    {several && <button type="button" onClick={onSwap}><ArrowLeftRight size={iconSize.md} aria-hidden="true" />Trocar os lados</button>}
    <button type="button" disabled={!liveCount} title={several ? 'Salva uma imagem só, com os celulares lado a lado' : 'Salva uma imagem da tela'} onClick={onCapture}><Camera size={iconSize.md} aria-hidden="true" />Capturar</button>
    <button type="button" className="recording-toggle" aria-pressed={recording} disabled={!liveCount && !recording} title={several ? 'Grava um vídeo só, com os celulares lado a lado' : 'Grava um vídeo da tela'} onClick={onRecord}>
      {recording ? <><span className="rec-dot" aria-hidden="true" />Parar gravação · {clock(elapsed)}</> : <><Circle size={iconSize.md} aria-hidden="true" />Gravar</>}</button>
    <button type="button" className="primary" title="Mostra só os celulares, com fundo limpo. Antes, ligue o Não Perturbe neles: as notificações aparecem aqui." onClick={onPresent}><MonitorPlay size={iconSize.md} aria-hidden="true" />Apresentar</button>
  </div>;
}
