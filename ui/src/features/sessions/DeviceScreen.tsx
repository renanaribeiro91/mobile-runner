import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { ArrowLeft, Camera, Circle, ExternalLink, Grid2X2, House, Minimize2, RotateCcw, ListChecks } from 'lucide-react';
import type { MirrorIn, MirrorOut } from './mirror-worker';
import { errorOf, messageFor, explain } from '../../runner-error';
import { ConfirmDialog } from '../confirm';
import { Hint } from '../hint';
import { AgentMark, useAgentMark } from './AgentMark';
import { stepsWanted, useRecordSteps } from './record-steps';
import { SavedNotice, saveFile, useSaved, type Saved } from './saved-file';

type ScreenEvent = { sessionId: string; kind: 'meta' | 'h264' | 'image' | 'wait' | 'off' | 'end'; width?: number; height?: number; interactive?: boolean; data?: Uint8Array; reason?: string; detail?: string; text?: string };
type Input = { action: 'tap'; x: number; y: number } | { action: 'swipe'; x: number; y: number; x2: number; y2: number; durationMs: number; path?: Timed[] }
  | { action: 'text'; text: string } | { action: 'key'; key: 'back' | 'home' | 'apps' | 'enter' | 'delete' } | { action: 'power-off' };

const actOf = (input: Exclude<Input, { action: 'power-off' }>) => input.action === 'tap' ? { action: 'tap', at: { x: input.x, y: input.y } }
  : input.action === 'swipe' ? { action: 'swipe', at: { x: input.x, y: input.y }, to: { x: input.x2, y: input.y2 }, durationMs: input.durationMs, ...(input.path ? { path: input.path } : {}) }
    : input.action === 'text' ? { action: 'type', text: input.text } : { action: 'press', key: input.key };
type Point = { x: number; y: number };
type Timed = Point & { t: number };
type Press = { start: Point; last: Point; at: number; live: boolean; path: Timed[] };
/** The path the person drew is replayed whole, as fast as they made it, up to this long and with this many samples. */
const PATH_MAX_MS = 1500;
const PATH_SAMPLES = 48;
const PATH_STEP = 4;
const TAP_SLOP = 12;
const TRAIL_POINTS = 240;
type DeviceWindow = { outside: boolean; closeOutside: boolean; openOutside: boolean; restart: boolean };
const OPEN_SIMULATOR_TIP = 'Abre o Simulador numa janela própria, fora do Runner. O aparelho e a sessão continuam como estão e a imagem segue aqui.';
const OPEN_EMULATOR_TIP = 'Abre o emulador numa janela própria, fora do Runner. Ele reinicia com janela, o que leva alguns segundos, e o app abre de novo; a sessão, os logs e o Live Reload continuam. Pergunta antes.';
const CLOSE_WINDOW_TIP = 'Fecha o aplicativo Simulador e todas as janelas dele, inclusive as de outros simuladores abertos: esses aparelhos continuam ligados e só perdem a janela. Nada reinicia; a sessão, a imagem aqui, os logs e o Live Reload seguem.';
const BRING_BACK_TIP = 'Fecha a janela do emulador: ele reinicia sem janela, o que leva alguns segundos, e o app abre de novo. A sessão, os logs e o Live Reload continuam e a imagem volta aqui. Pergunta antes.';
const START_OVER_TIP = 'Apaga o login e os dados do app neste aparelho, instala de novo o app desta sessão e abre. A sessão, os logs e o Live Reload continuam. Pergunta antes.';
const STEPS_ON_TIP = 'Passo a passo ligado: junto do vídeo sai um arquivo com cada toque, o minuto, as chamadas e os erros. O que você digita não é salvo. Clique para desligar.';
const STEPS_OFF_TIP = 'Passo a passo desligado: só o vídeo é salvo. Clique para salvar junto um arquivo com cada toque, o minuto, as chamadas e os erros.';
const recorderType = () => ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type)) ?? '';
/** What the session's action bar needs from the device area: it owns the picture, the bar owns the buttons. */
export type DeviceControls = { canCapture: boolean; capture(): void; canRecord: boolean; recording: boolean; elapsed: number; toggleRecording(): void; powerOff?(): void };
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Records any live picture (canvas or captured window) and saves it through the core into dataDir/recordings. */
export function useRecorder(sessionId: string, name: string, source: () => MediaStream | null, setNotice: (text: string) => void, setSaved: (saved: Saved) => void) {
  const [recording, setRecording] = useState<{ recorder: MediaRecorder; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const checking = useRef(false);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => { if (!document.hidden) setElapsed(Math.floor((Date.now() - recording.started) / 1000)); }, 500);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => () => { if (recording?.recorder.state === 'recording') recording.recorder.stop(); }, [recording]);
  function toggle() {
    if (recording) { if (recording.recorder.state === 'recording') recording.recorder.stop(); return; }
    const stream = source(); const mimeType = recorderType();
    if (!stream || !mimeType) { setNotice(messageFor('CORE_FAILURE')); return; }
    if (checking.current) return;
    checking.current = true;
    void window.runner.invoke('recording.check', { sessionId, steps: stepsWanted() })
      .then(() => start(stream, mimeType), error => setNotice(explain(error)))
      .finally(() => { checking.current = false; });
  }
  function start(stream: MediaStream, mimeType: string) {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
    const id = crypto.randomUUID(); const extension = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    let written: Promise<unknown> = Promise.resolve();
    // Each chunk goes to the core as it arrives, so a long recording never piles up in the page.
    let failure: unknown;
    const fail = (error: unknown) => { failure ??= error; if (recorder.state === 'recording') recorder.stop(); };
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      written = written.then(() => event.data.arrayBuffer()).then(buffer => window.runner.invoke('recording.append', { sessionId, id, extension, name, bytes: new Uint8Array(buffer) })).catch(fail);
    };
    // The screen draws only when the picture changes: a still screen would give an empty video, so a frame is asked for every second while recording.
    const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    const keep = track?.requestFrame ? setInterval(() => track.requestFrame?.(), 1000) : undefined;
    recorder.onstop = () => {
      clearInterval(keep);
      setRecording(null); setElapsed(0); setNotice('Salvando gravação…');
      void written.then(() => { if (failure) throw failure; return window.runner.invoke('recording.save', { sessionId, id, extension, name }); })
        .then(result => { setNotice(''); setSaved(result as Saved); }, error => setNotice(explain(error)));
    };
    recorder.start(1000);
    setNotice(''); setRecording({ recorder, started: Date.now() });
  }
  return { recording, elapsed, toggle };
}

/** Live screen of the session's device (Android emulator or phone, iPhone or Simulator), with touch, keys and recording. */
const FOCUS_READ_MS = 3000;
const PREPARING_TOUCH = 'Preparando o toque…';
const NO_TOUCH = 'No iPhone, o toque por aqui usa o controle do aparelho: ligue Controle pelo agente nesta sessão — ou use a janela do Simulador.';
export function DeviceScreen({ sessionId, deviceName, deviceOs, ios = false, kind, emulator, simulator, canStartOver = false, badge, note, onControls, onLive, picking = false, onPickEnd, fileName = 'aparelho' }: { fileName?: string; sessionId: string; deviceName?: string; deviceOs?: string; ios?: boolean; kind: string; emulator?: boolean; simulator?: boolean; canStartOver?: boolean; badge?: ReactElement | false; note?: ReactElement | false; onControls?: (controls: DeviceControls | null) => void; onLive?: (live: boolean) => void; /** While true the pointer picks an element of the app's page instead of touching the device. */ picking?: boolean; onPickEnd?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const meta = useRef<{ width: number; height: number; interactive: boolean } | null>(null);
  const [status, setStatus] = useState<'connecting' | 'live' | 'off' | 'ended' | 'unsupported'>('connecting');
  const [problem, setProblem] = useState('');
  useEffect(() => { onLive?.(status === 'live'); }, [status, onLive]);
  useEffect(() => () => onLive?.(false), [onLive]);
  const [waiting, setWaiting] = useState('');
  const [offText, setOffText] = useState('');
  const [interactive, setInteractive] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState(() => !document.hidden);
  const [attempt, setAttempt] = useState(0);
  // The last picture stays on the canvas while the window is away: coming back shows it at once and the live image replaces it, with no "opening" screen in between.
  const picture = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another session starts without a picture.
  useEffect(() => { picture.current = false; }, [sessionId]);
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useSaved();
  useEffect(() => { if (!notice || notice.endsWith('…')) return; const timer = setTimeout(() => setNotice(''), 8000); return () => clearTimeout(timer); }, [notice]);
  const { recording, elapsed, toggle: toggleRecording } = useRecorder(sessionId, `${fileName}-gravacao`, () => canvas.current?.captureStream(30) ?? null, setNotice, setSaved);
  const capture = () => {
    setNotice('');
    void shot().then(bytes => { if (!bytes) throw new Error('CORE_FAILURE'); return saveFile(sessionId, 'png', `${fileName}-captura`, bytes); }).then(setSaved, error => setNotice(explain(error)));
  };
  const mark = useAgentMark(sessionId);
  const typed = useRef('');
  const typingTimer = useRef(0);

  // Streams only while the panel is on screen and the window is visible, or while it records: hidden pages cost no device or CPU time, and a recording never freezes on the last frame.
  const streaming = (visible && shown) || Boolean(recording);
  useEffect(() => {
    const change = () => setShown(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  useEffect(() => {
    const node = holder.current; if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // The picture is decoded and painted by a worker that owns the canvas: the window's own thread only hands it bytes, so logs, clicks and scrolling never wait for a frame.
  const worker = useRef<Worker | null>(null);
  const shots = useRef(new Map<number, (bytes: Uint8Array | null) => void>());
  const shotId = useRef(0);
  useEffect(() => {
    const target = canvas.current; if (!target) return;
    const mirror = new Worker(new URL('./mirror-worker.ts', import.meta.url), { type: 'module' });
    const offscreen = target.transferControlToOffscreen();
    mirror.postMessage({ type: 'canvas', canvas: offscreen }, [offscreen]);
    mirror.onmessage = ({ data }: MessageEvent<MirrorOut>) => {
      if (data.type === 'frame') { picture.current = true; setStatus(current => current === 'live' ? current : 'live'); }
      else if (data.type === 'unsupported') setStatus('unsupported');
      else { shots.current.get(data.id)?.(data.bytes); shots.current.delete(data.id); }
    };
    worker.current = mirror;
    return () => { mirror.terminate(); worker.current = null; };
  }, []);
  const shot = () => new Promise<Uint8Array | null>(resolve => {
    const id = ++shotId.current; shots.current.set(id, resolve);
    worker.current?.postMessage({ type: 'png', id } satisfies MirrorIn);
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-opens the stream when the user clicks Reconectar.
  useEffect(() => {
    if (!streaming) return;
    const mirror = worker.current; if (!mirror) return;
    // Coming back asks for a new key frame: starting the stream again makes the device send one, and the picture is repainted once.
    mirror.postMessage({ type: 'start' } satisfies MirrorIn);
    const unsubscribe = window.runner.on(message => {
      if (message.event !== 'device.screen') return;
      const event = message.payload as unknown as ScreenEvent;
      if (event?.sessionId !== sessionId) return;
      if (event.kind === 'meta' && typeof event.width === 'number' && typeof event.height === 'number' && Number.isInteger(event.width) && Number.isInteger(event.height) && event.width > 0 && event.height > 0 && event.width <= 8192 && event.height <= 8192) {
        meta.current = { width: event.width, height: event.height, interactive: event.interactive === true };
        setDimensions({ width: event.width, height: event.height });
        setInteractive(event.interactive === true);
      } else if ((event.kind === 'h264' || event.kind === 'image') && event.data) {
        const data = event.data;
        mirror.postMessage({ type: event.kind, data } satisfies MirrorIn, [data.buffer]);
      } else if (event.kind === 'off' && event.text) {
        setOffText(event.text); setStatus('off');
      } else if (event.kind === 'wait' && event.text) {
        setWaiting(event.text);
      } else if (event.kind === 'end') {
        setStatus('ended'); setProblem(event.reason ? `${messageFor(event.reason)}${event.detail ? ` Motivo: ${event.detail}.` : ''}` : 'A transmissão da tela terminou. Selecione Reconectar para continuar.');
      }
    });
    setStatus(current => current === 'live' && picture.current && attempt === 0 ? current : 'connecting'); setProblem(''); setWaiting('');
    window.runner.invoke('device.stream', { sessionId, action: 'start', ...(attempt > 0 ? { retry: true } : {}) }).catch(error => {
      const { code, reason } = errorOf(error);
      setStatus('ended'); setProblem(reason ?? messageFor(code));
    });
    return () => {
      unsubscribe(); mirror.postMessage({ type: 'stop' } satisfies MirrorIn);
      void window.runner.invoke('device.stream', { sessionId, action: 'stop' }).catch(() => {});
    };
  }, [sessionId, streaming, attempt]);

  // An emulator started by the Runner has no window: the core says so (DEVICE_RESTART_REQUIRED) and showing it restarts it with one, after the person agrees; the image reconnects when it is back.
  // Taking it back inside the Runner is the same restart the other way (DEVICE_CLOSE_RESTART_REQUIRED); the Simulator closes at once, because the device stays on.
  const [asking, setAsking] = useState<'open' | 'close' | 'start-over' | null>(null);
  const [reopening, setReopening] = useState(false);
  const reopenBusy = useRef(false);
  const canOpenOutside = emulator || simulator;
  const [outside, setOutside] = useState<DeviceWindow | null>(null);
  const readWindow = useCallback(() => {
    if (!canOpenOutside) return;
    window.runner.invoke('device.capabilities', { sessionId, window: true }).then(result => { const found = (result as { window?: DeviceWindow }).window; if (found) setOutside(found); }, () => {});
  }, [sessionId, canOpenOutside]);
  // The person opens or closes the window outside the Runner too: look again when they come back to this one and when the picture starts.
  useEffect(() => {
    if (status !== 'live') return;
    readWindow();
    // Switching windows back and forth reads the device window at most once in a while: each read runs adb on the machine.
    let last = Date.now();
    const back = () => { if (Date.now() - last < FOCUS_READ_MS) return; last = Date.now(); readWindow(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [status, readWindow]);
  // The device answers again after being lost: the core already restarted the picture, so the window only says it came back.
  useEffect(() => window.runner.on(message => {
    if (message.event !== 'device.reconnected' || message.payload?.sessionId !== sessionId) return;
    setStatus(current => current === 'ended' ? 'connecting' : current); setProblem('');
    setNotice('O aparelho voltou.'); readWindow();
  }), [sessionId, readWindow]);
  async function moveWindow(kind: 'open' | 'close', restart: boolean) {
    if (reopenBusy.current) return;
    reopenBusy.current = true; setAsking(null); setReopening(true);
    if (restart) setNotice(kind === 'open' ? 'Reiniciando o emulador com janela…' : 'Reiniciando o emulador sem janela…');
    try {
      const done = await window.runner.invoke(kind === 'open' ? 'device.openOutside' : 'device.closeOutside', { sessionId, ...(restart ? { restart: true } : {}) }) as { alreadyOpen?: boolean; alreadyClosed?: boolean; restarted?: boolean };
      if (done.restarted) { setNotice(''); setAttempt(value => value + 1); }
      else if (done.alreadyOpen) setNotice('O emulador já tem uma janela própria.');
      else if (done.alreadyClosed) setNotice('O emulador já está dentro do Runner.');
    } catch (error) {
      const { code, reason } = errorOf(error);
      if (code === (kind === 'open' ? 'DEVICE_RESTART_REQUIRED' : 'DEVICE_CLOSE_RESTART_REQUIRED') && !restart) setAsking(kind);
      else setNotice(reason ?? messageFor(code));
    } finally { reopenBusy.current = false; setReopening(false); readWindow(); }
  }
  async function startOver() {
    if (reopenBusy.current) return;
    reopenBusy.current = true; setAsking(null); setReopening(true);
    setNotice('Começando do zero…');
    try {
      const done = await window.runner.invoke('device.startOver', { sessionId }) as { kept?: string };
      setNotice(done.kept ? 'O app foi instalado por cima e abriu: você não permitiu apagar o que já estava no aparelho, e os dados dele ficaram.' : 'O app foi instalado de novo e abriu.');
    }
    catch (error) { setNotice(explain(error)); }
    finally { reopenBusy.current = false; setReopening(false); }
  }

  const send = (input: Input) => {
    const request = input.action === 'power-off' ? window.runner.invoke('device.powerOff', { sessionId }) : window.runner.invoke('device.act', { sessionId, check: false, ...actOf(input) });
    // A touch that waits for the device's control to be ready says so, and is delivered when it is.
    const preparing = window.setTimeout(() => setNotice(PREPARING_TOUCH), 600);
    void request.then(() => { clearTimeout(preparing); setNotice(current => current === PREPARING_TOUCH ? '' : current); }, error => { clearTimeout(preparing); setNotice(explain(error)); });
  };

  const toDevice = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current?.getBoundingClientRect(); const size = meta.current;
    if (!box || !size || !canvas.current || !box.width || !box.height) return null;
    const sourceWidth = canvas.current.width || size.width;
    const sourceHeight = canvas.current.height || size.height;
    const scale = Math.min(box.width / sourceWidth, box.height / sourceHeight);
    const width = sourceWidth * scale; const height = sourceHeight * scale;
    const x = event.clientX - box.left - (box.width - width) / 2;
    const y = event.clientY - box.top - (box.height - height) / 2;
    if (x < 0 || y < 0 || x > width || y > height) return null;
    const clamp = (value: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(value)));
    return { x: clamp(x / width * size.width, size.width), y: clamp(y / height * size.height, size.height) };
  };
  // A press follows the pointer on the device while the device takes live touch (down, move and up as they happen); otherwise the gesture is sent when the pointer is released, with the path drawn meanwhile.
  const press = useRef<Press | null>(null);
  const liveTouch = useRef(false);
  const touchChain = useRef<Promise<unknown>>(Promise.resolve());
  const moveFrame = useRef(0);
  const moveBusy = useRef(false);
  const moveNext = useRef<Point | null>(null);
  const trailLine = useRef<SVGPolylineElement>(null);
  const trailPoints = useRef<Point[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asks again only when the device becomes interactive.
  useEffect(() => {
    liveTouch.current = false;
    if (!interactive || ios) return;
    let current = true;
    window.runner.invoke('device.capabilities', { sessionId, open: true }).then(result => { if (current) liveTouch.current = (result as { liveTouch?: boolean }).liveTouch === true; }, () => {});
    return () => { current = false; };
  }, [interactive, ios, sessionId]);
  useEffect(() => () => cancelAnimationFrame(moveFrame.current), []);
  const touch = (phase: 'down' | 'move' | 'up' | 'cancel', point: Point) => {
    const request = touchChain.current.then(() => window.runner.invoke('device.touch', { sessionId, phase, ...point }));
    touchChain.current = request.catch(() => {});
    return request;
  };
  // A device that stops taking live touch keeps working: the press that was in flight is sent whole when released, and the next ones too.
  const liveFailed = () => { liveTouch.current = false; if (press.current) press.current.live = false; };
  const showTrail = () => trailLine.current?.setAttribute('points', trailPoints.current.map(point => `${point.x},${point.y}`).join(' '));
  const endTrail = () => { trailPoints.current = []; showTrail(); };
  const stopMoves = () => { cancelAnimationFrame(moveFrame.current); moveFrame.current = 0; moveNext.current = null; };
  // Picking: one request per frame at most, the latest point only; a point that arrives while one is in flight waits for it and replaces any older one (no queue).
  const hovered = useRef<{ x: number; y: number } | null>(null);
  const hoverFrame = useRef(0);
  const hoverBusy = useRef(false);
  const failedPick = (error: unknown) => { setNotice(explain(error)); onPickEnd?.(); };
  function sendHover() {
    hoverFrame.current = 0;
    const point = hovered.current;
    if (!point || hoverBusy.current) return;
    hovered.current = null; hoverBusy.current = true;
    window.runner.invoke('inspector.pick', { sessionId, action: 'hover', ...point }).catch(failedPick).finally(() => {
      hoverBusy.current = false;
      if (hovered.current && !hoverFrame.current) hoverFrame.current = requestAnimationFrame(sendHover);
    });
  }
  function flushMove() {
    moveFrame.current = 0;
    const point = moveNext.current;
    if (!point || moveBusy.current) return;
    moveNext.current = null; moveBusy.current = true;
    touch('move', point).catch(liveFailed).finally(() => {
      moveBusy.current = false;
      if (moveNext.current && !moveFrame.current) moveFrame.current = requestAnimationFrame(flushMove);
    });
  }
  function followPress(gesture: Press, event: React.PointerEvent<HTMLCanvasElement>) {
    const point = toDevice(event); if (!point) return;
    gesture.last = point;
    const sampled = gesture.path[gesture.path.length - 1];
    if (!gesture.live && Math.hypot(point.x - sampled.x, point.y - sampled.y) >= PATH_STEP) gesture.path.push({ ...point, t: Math.round(performance.now() - gesture.at) });
    if (gesture.live) {
      // One move in flight at most: while it is answered only the newest point waits.
      moveNext.current = point;
      if (!moveFrame.current) moveFrame.current = requestAnimationFrame(flushMove);
      return;
    }
    if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < TAP_SLOP) return;
    trailPoints.current = [...trailPoints.current.slice(-TRAIL_POINTS), point];
    showTrail();
  }
  function pointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (press.current) { followPress(press.current, event); return; }
    if (!picking) return;
    const point = toDevice(event); if (!point) return;
    hovered.current = point;
    if (!hoverFrame.current) hoverFrame.current = requestAnimationFrame(sendHover);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only turning picking off matters.
  useEffect(() => {
    if (!picking) return;
    return () => { cancelAnimationFrame(hoverFrame.current); hoverFrame.current = 0; hovered.current = null; void window.runner.invoke('inspector.pick', { sessionId, action: 'stop' }).catch(() => {}); };
  }, [picking]);
  function pointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (picking) {
      const spot = toDevice(event); if (!spot) return;
      event.preventDefault();
      window.runner.invoke('inspector.pick', { sessionId, action: 'select', ...spot }).catch(failedPick);
      onPickEnd?.();
      return;
    }
    if (!interactive) { if (ios && status === 'live') setNotice(NO_TOUCH); return; }
    const point = toDevice(event); if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const live = liveTouch.current;
    press.current = { start: point, last: point, at: performance.now(), live, path: [{ ...point, t: 0 }] };
    trailPoints.current = [point];
    if (live) touch('down', point).catch(liveFailed);
  }
  /** What a released press does on a device that does not follow the pointer: a tap, or the whole path of the swipe with its own speed (a slower one than PATH_MAX_MS is sped up to it). */
  function releaseGesture(gesture: Press, end: Point) {
    const moved = Math.hypot(end.x - gesture.start.x, end.y - gesture.start.y);
    if (moved < TAP_SLOP) { send({ action: 'tap', x: gesture.start.x, y: gesture.start.y }); return; }
    const elapsed = Math.max(50, Math.round(performance.now() - gesture.at));
    const squeeze = Math.min(1, PATH_MAX_MS / elapsed);
    const stride = Math.ceil(gesture.path.length / PATH_SAMPLES);
    const kept = gesture.path.filter((_, at) => at % stride === 0);
    const path = [...kept, { ...end, t: elapsed }].map(point => ({ x: point.x, y: point.y, t: Math.round(point.t * squeeze) }));
    send({ action: 'swipe', x: gesture.start.x, y: gesture.start.y, x2: end.x, y2: end.y, durationMs: Math.max(50, Math.round(elapsed * squeeze)), path });
  }
  function pointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const gesture = press.current; press.current = null;
    stopMoves(); endTrail();
    if (!gesture) return;
    const end = toDevice(event) ?? gesture.last;
    if (!gesture.live) { releaseGesture(gesture, end); return; }
    touch('up', end).catch(() => { liveTouch.current = false; releaseGesture(gesture, end); });
  }
  function cancelPress() {
    const gesture = press.current; press.current = null;
    stopMoves(); endTrail();
    if (gesture?.live) void touch('cancel', gesture.last).catch(() => {});
  }
  const wheelAt = useRef(0);
  function wheel(event: React.WheelEvent<HTMLCanvasElement>) {
    const size = meta.current; const point = toDevice(event);
    if (!interactive || !size || !point || performance.now() - wheelAt.current < 250) return;
    wheelAt.current = performance.now();
    const distance = Math.round(Math.sign(event.deltaY) * size.height * 0.3);
    send({ action: 'swipe', x: point.x, y: point.y, x2: point.x, y2: Math.min(size.height - 1, Math.max(0, point.y - distance)), durationMs: 200 });
  }
  function keyDown(event: React.KeyboardEvent<HTMLCanvasElement>) {
    if (!interactive || event.metaKey || event.ctrlKey || event.altKey) return;
    const flushTyped = () => { if (typed.current) send({ action: 'text', text: typed.current }); typed.current = ''; };
    const keys: Record<string, 'enter' | 'delete' | 'back'> = ios ? { Enter: 'enter', Backspace: 'delete' } : { Enter: 'enter', Backspace: 'delete', Escape: 'back' };
    if (keys[event.key]) { event.preventDefault(); clearTimeout(typingTimer.current); flushTyped(); send({ action: 'key', key: keys[event.key] }); return; }
    if (event.key.length !== 1 || /[\x00-\x1F\x7F]/.test(event.key)) return;
    setNotice('');
    event.preventDefault();
    // Letters are batched: one adb call per word instead of one per key keeps typing responsive.
    typed.current += event.key;
    clearTimeout(typingTimer.current); typingTimer.current = window.setTimeout(flushTyped, 150);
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
      badge={<>{badge}<span className="badge" data-tone={status === 'live' ? 'ok' : undefined} title="Imagem do aparelho">{status === 'live' ? 'Ao vivo' : status === 'connecting' ? 'Conectando…' : status === 'unsupported' ? 'Sem vídeo' : 'Sem imagem'}</span></>} />
    <div className="device-frame" data-state={status} style={dimensions ? { aspectRatio: `${dimensions.width} / ${dimensions.height}` } : undefined}>
      {recording && <span className="recording-indicator" role="status"><span aria-hidden="true" />Gravando {clock(elapsed)}</span>}
      <AgentMark mark={mark} aspect={dimensions ? dimensions.width / dimensions.height : undefined} />
      {dimensions && <svg className="drag-trail" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true"><polyline ref={trailLine} /></svg>}
      <canvas ref={canvas} tabIndex={0} role="img" aria-label={interactive ? `${label}. Clique para tocar, arraste para rolar e digite para escrever.` : label}
        data-testid="device-screen" data-picking={picking || undefined} onPointerMove={pointerMove} onPointerDown={pointerDown} onPointerUp={pointerUp} onPointerCancel={cancelPress} onLostPointerCapture={cancelPress} onWheel={wheel} onKeyDown={keyDown} />
      {status !== 'live' && <div className="device-overlay">
        {status === 'connecting' && <p>{waiting ? `Preparando a tela: ${waiting}.` : 'Abrindo a tela do aparelho…'}</p>}
        {status === 'off' && <p>{offText}</p>}
        {status === 'unsupported' && <p>Não foi possível mostrar a tela aqui. O app continua rodando no aparelho.</p>}
        {status === 'ended' && <><p>{problem}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Reconectar</button></>}
      </div>}
    </div>
    {(interactive || status === 'live' || recording) && <Tooltip.Provider><div className="device-tools" role="toolbar" aria-label="Ações do aparelho">
      {interactive && <fieldset className="device-tools-group"><legend className="sr-only">Teclas do aparelho</legend>
        {!ios && <DeviceTooltip label="Voltar (Esc)"><button type="button" aria-label="Voltar" onClick={() => send({ action: 'key', key: 'back' })}><DeviceToolIcon kind="back" /></button></DeviceTooltip>}
        <DeviceTooltip label="Início"><button type="button" aria-label="Início" onClick={() => send({ action: 'key', key: 'home' })}><DeviceToolIcon kind="home" /></button></DeviceTooltip>
        {!ios && <DeviceTooltip label="Apps recentes"><button type="button" aria-label="Apps recentes" onClick={() => send({ action: 'key', key: 'apps' })}><DeviceToolIcon kind="apps" /></button></DeviceTooltip>}
        {canOpenOutside && !outside?.closeOutside && !outside?.restart && <DeviceTooltip label={emulator ? OPEN_EMULATOR_TIP : OPEN_SIMULATOR_TIP}><button type="button" aria-label="Abrir fora do Runner" disabled={reopening} aria-busy={reopening} onClick={() => { void moveWindow('open', false); }}><ExternalLink size={16} aria-hidden="true" /></button></DeviceTooltip>}
        {canOpenOutside && outside?.closeOutside && <DeviceTooltip label={emulator ? BRING_BACK_TIP : CLOSE_WINDOW_TIP}><button type="button" aria-label={emulator ? 'Trazer de volta para o Runner' : 'Fechar a janela'} disabled={reopening} aria-busy={reopening} onClick={() => { void moveWindow('close', false); }}><Minimize2 size={16} aria-hidden="true" /></button></DeviceTooltip>}
        {canStartOver && <DeviceTooltip label={START_OVER_TIP}><button type="button" aria-label="Começar do zero" disabled={reopening} aria-busy={reopening} onClick={() => setAsking('start-over')}><RotateCcw size={16} aria-hidden="true" /></button></DeviceTooltip>}
      </fieldset>}
      <MediaTools canCapture={status === 'live'} onCapture={capture} canRecord={status === 'live' || !!recording} recording={!!recording} elapsed={elapsed} onToggle={toggleRecording} />
    </div></Tooltip.Provider>}
    {note}
    {notice && <p aria-live="polite">{notice}</p>}
    {emulator && (asking === 'open' || asking === 'close') && <ConfirmDialog open title={asking === 'open' ? 'Abrir fora do Runner?' : 'Trazer de volta para o Runner?'} confirmLabel={asking === 'open' ? 'Reiniciar com janela' : 'Reiniciar sem janela'} confirmTone="primary" onCancel={() => setAsking(null)} onConfirm={() => { void moveWindow(asking, true); }}>
      <p>{asking === 'open' ? 'O emulador vai reiniciar com janela; a sessão reinstala o app.' : 'O emulador vai reiniciar sem janela e o app abre de novo. A sessão, os logs e o Live Reload continuam.'}</p>
    </ConfirmDialog>}
    {asking === 'start-over' && <ConfirmDialog open title="Começar do zero?" confirmLabel="Começar do zero" onCancel={() => setAsking(null)} onConfirm={() => { void startOver(); }}>
      <p>O app sai deste aparelho, com o login e os dados dele, e o app desta sessão é instalado de novo e aberto. A sessão, os logs e o Live Reload continuam.</p>
    </ConfirmDialog>}
    {saved && <SavedNotice saved={saved} />}
  </div>;
}

export function DeviceHead({ name, kind, hint, badge }: { name: string; kind: string; hint?: ReactElement | false; badge?: ReactElement | false }) {
  return <div className="device-head">
    <strong className="device-name" title={name}>{kind ? name.replace(/\s*\((?:iOS|Android)[^)]*\)\s*$/i, '') : name}</strong>
    <span className="device-kind">{kind}</span>
    <span className="device-head-end">{badge}{hint}</span>
  </div>;
}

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

export function DeviceToolIcon({ kind }: { kind: 'back' | 'home' | 'apps' }) {
  const Icon = { back: ArrowLeft, home: House, apps: Grid2X2 }[kind];
  return <Icon size={18} strokeWidth={1.7} aria-hidden="true" />;
}

export function DeviceTooltip({ label, children }: { label: string; children: ReactElement }) {
  return <Tooltip.Root><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal>
    <Tooltip.Content className="tooltip" sideOffset={6}>{label}</Tooltip.Content>
  </Tooltip.Portal></Tooltip.Root>;
}

