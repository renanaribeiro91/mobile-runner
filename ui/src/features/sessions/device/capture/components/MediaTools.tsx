import { Camera, Circle, ListChecks } from 'lucide-react';
import { STEPS_OFF_TIP, STEPS_ON_TIP } from '../../buttons/constants/device-tips.constants';
import { DeviceTooltip } from '../../buttons/components/DeviceTooltip';
import { clock } from '../../../shared/time/model/elapsed';
import { useRecordSteps } from '../hooks/use-record-steps';

/** Capturar and Gravar as icons with a tip: the same pair on the device bar and on the browser bar. Recording shows a red dot and the time in the button itself. */
export function MediaTools({ canCapture, onCapture, canRecord, recording, elapsed, onToggle }: { canCapture: boolean; onCapture: () => void; canRecord: boolean; recording: boolean; elapsed: number; onToggle: () => void }) {
  const [steps, toggleSteps] = useRecordSteps();
  return <fieldset className="device-tools-group"><legend className="sr-only">Capturar e gravar</legend>
    <DeviceTooltip label="Capturar a tela"><button type="button" aria-label="Capturar a tela" disabled={!canCapture} onClick={onCapture}><Camera size={16} aria-hidden="true" /></button></DeviceTooltip>
    <DeviceTooltip label={recording ? 'Parar gravação' : 'Gravar a tela'}><button type="button" className="recording-toggle" aria-label={recording ? `Parar gravação, ${clock(elapsed)}` : 'Gravar a tela'} aria-pressed={recording} disabled={!canRecord} onClick={onToggle}>
      {recording ? <><span className="rec-dot" aria-hidden="true" />{clock(elapsed)}</> : <Circle size={16} aria-hidden="true" />}</button></DeviceTooltip>
    <DeviceTooltip label={steps ? STEPS_ON_TIP : STEPS_OFF_TIP}><button type="button" aria-label="Salvar passo a passo com o vídeo" aria-pressed={steps} disabled={recording} onClick={toggleSteps}><ListChecks size={16} aria-hidden="true" /></button></DeviceTooltip>
  </fieldset>;
}
