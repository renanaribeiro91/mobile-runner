import { useEffect, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { explain, failure } from '../../runner-error';
import { Hint } from '../hint';
import { useLiveScreen } from '../live-screen/use-live-screen';
import { useRecorder } from '../live-screen/use-recorder';
import { SavedNotice, saveFile, useSaved } from '../saved-file';
import { useWindowTask } from '../window-tasks';
import { AgentMark, useAgentMark } from './AgentMark';
import { DeviceButtons } from './DeviceButtons';
import { DeviceDialogs } from './DeviceDialogs';
import { DeviceHead } from './DeviceHead';
import { pointOn, sendInput, type Input } from './device-input';
import { clock } from './elapsed';
import { MediaTools } from './MediaTools';
import { useDeviceKeys } from './use-device-keys';
import { useDevicePress } from './use-device-press';
import { useDeviceWindow } from './use-device-window';
import { useElementPick } from './use-element-pick';

/** What the session's action bar needs from the device area: it owns the picture, the bar owns the buttons. */
export type DeviceControls = { canCapture: boolean; capture(): void; canRecord: boolean; recording: boolean; elapsed: number; toggleRecording(): void; powerOff?(): void };
const LIVE_WAIT_MS = 30000;
const PREPARING_MS = 600;
const PREPARING_TOUCH = 'Preparando o toque…';
const NO_TOUCH = 'No iPhone, o toque por aqui usa o controle do aparelho: ligue Controle pelo agente nesta sessão — ou use a janela do Simulador.';
const pictureLabels: Record<string, string> = { live: 'Ao vivo', connecting: 'Conectando…', unsupported: 'Sem vídeo' };

type Props = {
  fileName?: string; sessionId: string; deviceName?: string; deviceOs?: string; ios?: boolean; kind: string; emulator?: boolean; simulator?: boolean; canStartOver?: boolean; badge?: ReactElement | false; note?: ReactElement | false; onControls?: (controls: DeviceControls | null) => void; onLive?: (live: boolean) => void;
  /** While true the pointer picks an element of the app's page instead of touching the device. */
  picking?: boolean; onPickEnd?: () => void
};

/** Live screen of the session's device (Android emulator or phone, iPhone or Simulator), with touch, keys and recording. */
export function DeviceScreen({ sessionId, deviceName, deviceOs, ios = false, kind, emulator, simulator, canStartOver = false, badge, note, onControls, onLive, picking = false, onPickEnd, fileName = 'aparelho' }: Props) {
  // Held on while it records, and while the agent waits for the picture to record it.
  const [recorded, setRecorded] = useState(false);
  const [held, setHeld] = useState(0);
  const { canvas, holder, meta, status, setStatus, problem, setProblem, waiting, offText, interactive, dimensions, setAttempt, shot } = useLiveScreen({ sessionId }, { keep: recorded || held > 0 });
  useEffect(() => { onLive?.(status === 'live'); }, [status, onLive]);
  useEffect(() => () => onLive?.(false), [onLive]);
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useSaved();
  useEffect(() => { if (!notice || notice.endsWith('…')) return; const timer = setTimeout(() => setNotice(''), 8000); return () => clearTimeout(timer); }, [notice]);
  const { recording, elapsed, toggle: toggleRecording, begin, finish } = useRecorder({ sessionId, name: `${fileName}-gravacao`, source: () => canvas.current?.captureStream(30) ?? null, setNotice, setSaved });
  useEffect(() => setRecorded(Boolean(recording)), [recording]);
  const live = useRef(false);
  live.current = status === 'live';
  useWindowTask(`session.record:${sessionId}`, async payload => {
    if (payload.action === 'stop') return finish();
    setHeld(count => count + 1);
    try {
      for (const end = Date.now() + LIVE_WAIT_MS; !live.current; await new Promise(resolve => setTimeout(resolve, 200))) if (Date.now() > end) throw failure('SCREEN_STREAM_FAILED');
      await begin(payload.steps === true);
      setRecorded(true);
      return { recording: true };
    } finally { setHeld(count => count - 1); }
  });
  const capture = () => {
    setNotice('');
    void shot().then(bytes => { if (!bytes) throw failure('CORE_FAILURE'); return saveFile(sessionId, 'png', `${fileName}-captura`, bytes); }).then(setSaved, error => setNotice(explain(error)));
  };
  const mark = useAgentMark(sessionId);
  const canOpenOutside = Boolean(emulator || simulator);
  const device = useDeviceWindow({ sessionId, canOpenOutside, live: status === 'live', setNotice, onRestarted: () => setAttempt(value => value + 1),
    onBack: () => { setStatus(current => current === 'ended' ? 'connecting' : current); setProblem(''); } });

  const send = (input: Input) => {
    // A touch that waits for the device's control to be ready says so, and is delivered when it is.
    const preparing = window.setTimeout(() => setNotice(PREPARING_TOUCH), PREPARING_MS);
    void sendInput(sessionId, input).then(() => { clearTimeout(preparing); setNotice(current => current === PREPARING_TOUCH ? '' : current); }, error => { clearTimeout(preparing); setNotice(explain(error)); });
  };
  const toDevice = (event: { clientX: number; clientY: number }) => pointOn(canvas.current, meta.current, event);
  const press = useDevicePress({ sessionId, interactive, ios, toDevice, send });
  const keys = useDeviceKeys({ interactive, ios, size: meta, toDevice, send, onTyping: () => setNotice('') });
  const pick = useElementPick({ sessionId, picking, onFail: error => setNotice(explain(error)), onEnd: onPickEnd });
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (press.follow(event) || !picking) return;
    const point = toDevice(event); if (point) pick.hover(point);
  }
  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (picking) { const point = toDevice(event); if (point) { event.preventDefault(); pick.select(point); } }
    else if (interactive) press.begin(event);
    else if (ios && status === 'live') setNotice(NO_TOUCH);
  }

// biome-ignore lint/correctness/useExhaustiveDependencies: a tela é remontada por sessão (key); o painel só precisa ser reenviado quando estes valores mudam.
  useEffect(() => {
    onControls?.({ canCapture: status === 'live', capture, canRecord: status === 'live' || !!recording,
      recording: !!recording, elapsed, toggleRecording, ...(emulator ? { powerOff: () => send({ action: 'power-off' }) } : {}) });
  }, [status, recording, elapsed, emulator]);
// biome-ignore lint/correctness/useExhaustiveDependencies: limpa os controles só ao desmontar.
  useEffect(() => () => onControls?.(null), []);

  const label = deviceName ? `Tela de ${deviceName}` : 'Tela do aparelho';
  return <div className="device-panel" ref={holder}>
    <DeviceHead name={deviceName ?? 'Aparelho'} kind={[kind, deviceOs].filter(Boolean).join(' · ')}
      hint={status === 'live' && <Hint label="a tela do aparelho" text={ios ? 'Clique para tocar, arraste para deslizar e digite no teclado.' : 'Clique para tocar, arraste para deslizar, digite no teclado (Esc volta).'} />}
      badge={<>{badge}<span className="badge" data-tone={status === 'live' ? 'ok' : undefined} title="Imagem do aparelho">{pictureLabels[status] ?? 'Sem imagem'}</span></>} />
    <div className="device-frame" data-state={status} style={dimensions ? { aspectRatio: `${dimensions.width} / ${dimensions.height}` } : undefined}>
      {recording && <span className="recording-indicator" role="status"><span aria-hidden="true" />Gravando {clock(elapsed)}</span>}
      <AgentMark mark={mark} aspect={dimensions ? dimensions.width / dimensions.height : undefined} />
      {dimensions && <svg className="drag-trail" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true"><polyline ref={press.trailLine} /></svg>}
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={interactive ? `${label}. Clique para tocar, arraste para rolar e digite para escrever.` : label}
        data-testid="device-screen" data-picking={picking || undefined} onPointerMove={pointerMove} onPointerDown={pointerDown} onPointerUp={press.end} onPointerCancel={press.cancel} onLostPointerCapture={press.cancel} onWheel={keys.wheel} onKeyDown={keys.keyDown} />
      {status !== 'live' && <div className="device-overlay">
        {status === 'connecting' && <p>{waiting ? `Preparando a tela: ${waiting}.` : 'Abrindo a tela do aparelho…'}</p>}
        {status === 'off' && <p>{offText}</p>}
        {status === 'unsupported' && <p>Não foi possível mostrar a tela aqui. O app continua rodando no aparelho.</p>}
        {status === 'ended' && <><p>{problem}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Reconectar</button></>}
      </div>}
    </div>
    {(interactive || status === 'live' || recording) && <Tooltip.Provider><div className="device-tools" role="toolbar" aria-label="Ações do aparelho">
      {interactive && <DeviceButtons ios={ios} emulator={emulator} canOpenOutside={canOpenOutside} canStartOver={canStartOver} device={device} send={send} />}
      <MediaTools canCapture={status === 'live'} onCapture={capture} canRecord={status === 'live' || !!recording} recording={!!recording} elapsed={elapsed} onToggle={toggleRecording} />
    </div></Tooltip.Provider>}
    {note}
    {notice && <p aria-live="polite">{notice}</p>}
    <DeviceDialogs emulator={emulator} device={device} />
    {saved && <SavedNotice saved={saved} />}
  </div>;
}
