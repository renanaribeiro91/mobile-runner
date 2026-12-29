import { useEffect, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Hint } from '../../../../../shared/text/components/Hint';
import { useLiveScreen } from '../../../../live-screen/stream/hooks/use-live-screen';
import { SavedNotice } from '../../../../../shared/saved-file/components/SavedNotice';
import { AgentMark } from '../../../agent/mark/components/AgentMark';
import { useAgentMark } from '../../../agent/mark/hooks/use-agent-mark';
import { DeviceButtons } from '../../buttons/components/DeviceButtons';
import { DeviceDialogs } from '../../buttons/components/DeviceDialogs';
import { DeviceHead } from './DeviceHead';
import { clock } from '../../../shared/time/model/elapsed';
import { MediaTools } from '../../capture/components/MediaTools';
import { ScreenOverlay } from './ScreenOverlay';
import { useDeviceWindow } from '../../buttons/hooks/use-device-window';
import { useScreenCapture } from '../../capture/hooks/use-screen-capture';
import { useScreenTouch } from '../../touch/hooks/use-screen-touch';
import type { Props } from '../types/device-screen.types';
import { pictureLabels } from '../constants/picture-labels.constants';

/** Live screen of the session's device (Android emulator or phone, iPhone or Simulator), with touch, keys and recording. */
export function DeviceScreen({ sessionId, deviceName, deviceOs, ios = false, kind, emulator, simulator, canStartOver = false, badge, note, preview = false, onControls, onLive, picking = false, onPickEnd, fileName = 'aparelho' }: Props) {
  const [keep, setKeep] = useState(false);
  const { canvas, holder, meta, status, setStatus, problem, setProblem, waiting, guide, interactive: takesTouch, dimensions, setAttempt, shot } = useLiveScreen({ sessionId }, { keep });
  // While the app is made the device is only looked at.
  const interactive = takesTouch && !preview;
  useEffect(() => { onLive?.(status === 'live'); }, [status, onLive]);
  useEffect(() => () => onLive?.(false), [onLive]);
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!notice || notice.endsWith('…')) return; const timer = setTimeout(() => setNotice(''), 8000); return () => clearTimeout(timer); }, [notice]);
  const { recording, elapsed, toggle: toggleRecording, capture, saved } = useScreenCapture({ sessionId, fileName, canvas, status, shot, onKeep: setKeep, setNotice });
  const reconnect = () => setAttempt(value => value + 1);
  const mark = useAgentMark(sessionId);
  const canOpenOutside = Boolean(emulator || simulator);
  const device = useDeviceWindow({ sessionId, canOpenOutside, live: status === 'live', setNotice, onRestarted: reconnect,
    onBack: () => { setStatus(current => current === 'ended' ? 'connecting' : current); setProblem(''); } });

  const { send, trailLine, outline, handlers } = useScreenTouch({ sessionId, canvas, meta, interactive, ios, picking, onPickEnd, setNotice });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a tela é remontada por sessão (key); o painel só precisa ser reenviado quando estes valores mudam.
  useEffect(() => {
    onControls?.({ canCapture: status === 'live', capture, canRecord: status === 'live' || recording,
      recording: recording, elapsed, toggleRecording, ...(emulator ? { powerOff: () => send({ action: 'power-off' }) } : {}) });
  }, [status, recording, elapsed, emulator]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: limpa os controles só ao desmontar.
  useEffect(() => () => onControls?.(null), []);

  const label = deviceName ? `Tela de ${deviceName}` : 'Tela do aparelho';
  return <div className="device-panel" ref={holder}>
    <DeviceHead name={deviceName ?? 'Aparelho'} kind={[kind, deviceOs].filter(Boolean).join(' · ')}
      hint={status === 'live' && !preview && <Hint label="a tela do aparelho" text={ios ? 'Clique para tocar, arraste para deslizar e digite no teclado.' : 'Clique para tocar, arraste para deslizar, digite no teclado (Esc volta).'} />}
      badge={<>{badge}<span className="badge" data-tone={status === 'live' ? 'ok' : undefined} title="Imagem do aparelho">{guide ? pictureLabels.waiting : pictureLabels[status] ?? 'Sem imagem'}</span></>} />
    <div className="device-frame" data-state={status} style={dimensions ? { aspectRatio: `${dimensions.width} / ${dimensions.height}` } : undefined}>
      {recording && <span className="recording-indicator" role="status"><span aria-hidden="true" />Gravando {clock(elapsed)}</span>}
      <AgentMark mark={mark} aspect={dimensions ? dimensions.width / dimensions.height : undefined} />
      {dimensions && <svg className="drag-trail" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true"><polyline ref={trailLine} /></svg>}
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={interactive ? `${label}. Clique para tocar, arraste para rolar e digite para escrever.` : label}
        data-testid="device-screen" data-picking={picking || undefined} {...handlers} />
      <div className="element-outline" ref={outline} data-testid="element-outline" aria-hidden="true" hidden />
      {notice && <p className="device-notice" aria-live="polite">{notice}</p>}
      <ScreenOverlay guide={guide} status={status} waiting={waiting} problem={problem} onReconnect={reconnect} />
    </div>
    {!preview && (interactive || status === 'live' || recording) && <Tooltip.Provider><div className="device-tools" role="toolbar" aria-label="Ações do aparelho">
      {interactive && <DeviceButtons ios={ios} emulator={emulator} canOpenOutside={canOpenOutside} canStartOver={canStartOver} device={device} send={send} />}
      <MediaTools canCapture={status === 'live'} onCapture={capture} canRecord={status === 'live' || recording} recording={recording} elapsed={elapsed} onToggle={toggleRecording} />
    </div></Tooltip.Provider>}
    {note}
    <DeviceDialogs emulator={emulator} device={device} />
    {saved && <SavedNotice saved={saved} />}
  </div>;
}
