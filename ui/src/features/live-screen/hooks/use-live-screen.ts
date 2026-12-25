import { invoke, onRunner } from '../../../shared/runner/runner';
import { useEffect, useRef, useState } from 'react';
import { errorOf, messageFor } from '../../../shared/runner/runner-error';
import type { MirrorIn, MirrorOut } from '../model/screen-worker';

/** Whose picture it is: the device of a session, or a phone mirrored with no session. */
export type ScreenTarget = { sessionId: string } | { deviceId: string };
/** `lost`: the phone went away and the core is bringing the picture back; the last one stays on the canvas. */
export type ScreenStatus = 'connecting' | 'live' | 'lost' | 'ended' | 'unsupported';
type ScreenEvent = { sessionId?: string; deviceId?: string; kind: 'meta' | 'h264' | 'image' | 'wait' | 'lost' | 'end'; width?: number; height?: number; interactive?: boolean; data?: Uint8Array; reason?: string; detail?: string; text?: string };
type Size = { width: number; height: number };
const MAX_PIXELS = 8192;
/** The last picture stays while the stream opens again; past this it no longer passes for a live one. */
const STALE_MS = 1500;
const validSize = (event: ScreenEvent): event is ScreenEvent & Size => [event.width, event.height].every(value => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_PIXELS);

/** The live picture of one device: every screen that shows a phone draws it through here. It streams only while it is on screen, or while `keep` (a recording, a request of the agent) holds it. */
export function useLiveScreen(target: ScreenTarget, { keep = false }: { keep?: boolean } = {}) {
  const field = 'sessionId' in target ? 'sessionId' : 'deviceId';
  const id = 'sessionId' in target ? target.sessionId : target.deviceId;
  const canvas = useRef<HTMLCanvasElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const meta = useRef<(Size & { interactive: boolean }) | null>(null);
  const [status, setStatus] = useState<ScreenStatus>('connecting');
  const [problem, setProblem] = useState('');
  const [waiting, setWaiting] = useState('');
  const [interactive, setInteractive] = useState(false);
  const [dimensions, setDimensions] = useState<Size | null>(null);
  const [painted, setPainted] = useState<Size | null>(null);
  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState(() => !document.hidden);
  const [attempt, setAttempt] = useState(0);
  // The last picture stays on the canvas while the window is away: coming back shows it at once and the live image replaces it, with no "opening" screen in between.
  const picture = useRef(false);
  const stale = useRef<ReturnType<typeof setTimeout>>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another device starts without a picture.
  useEffect(() => { picture.current = false; }, [id]);

  // Hidden pages cost no device or CPU time, and a recording never freezes on the last frame.
  const streaming = (visible && shown) || keep;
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
    const node = canvas.current; if (!node) return;
    const painter = new Worker(new URL('../model/screen-worker.ts', import.meta.url), { type: 'module' });
    const offscreen = node.transferControlToOffscreen();
    painter.postMessage({ type: 'canvas', canvas: offscreen }, [offscreen]);
    painter.onmessage = ({ data }: MessageEvent<MirrorOut>) => {
      if (data.type === 'frame') { clearTimeout(stale.current); picture.current = true; setPainted({ width: data.width, height: data.height }); setStatus(current => current === 'live' ? current : 'live'); }
      else if (data.type === 'unsupported') setStatus('unsupported');
      else { shots.current.get(data.id)?.(data.bytes); shots.current.delete(data.id); }
    };
    worker.current = painter;
    return () => { painter.terminate(); worker.current = null; };
  }, []);
  const shot = () => new Promise<Uint8Array | null>(resolve => {
    const next = ++shotId.current; shots.current.set(next, resolve);
    worker.current?.postMessage({ type: 'png', id: next } satisfies MirrorIn);
  });

  // `attempt` re-opens the stream when the user clicks Reconectar.
  useEffect(() => {
    if (!streaming) return;
    const painter = worker.current; if (!painter) return;
    // Coming back asks for a new key frame: starting the stream again makes the device send one, and the picture is repainted once.
    painter.postMessage({ type: 'start' } satisfies MirrorIn);
    const unsubscribe = onRunner('device.screen', payload => {
      const event = payload as unknown as ScreenEvent;
      if (event?.[field] !== id) return;
      if (event.kind === 'meta' && validSize(event)) {
        meta.current = { width: event.width, height: event.height, interactive: event.interactive === true };
        setDimensions({ width: event.width, height: event.height });
        setInteractive(event.interactive === true);
      } else if ((event.kind === 'h264' || event.kind === 'image') && event.data) {
        const data = event.data;
        painter.postMessage({ type: event.kind, data } satisfies MirrorIn, [data.buffer]);
      } else if (event.kind === 'wait' && event.text) {
        setWaiting(event.text); setStatus(current => current === 'lost' ? 'connecting' : current);
      } else if (event.kind === 'lost') {
        painter.postMessage({ type: 'start' } satisfies MirrorIn);
        setStatus('lost'); setWaiting(event.text ?? '');
      } else if (event.kind === 'end') {
        setStatus('ended'); setProblem(event.reason ? `${messageFor(event.reason)}${event.detail ? ` Motivo: ${event.detail}.` : ''}` : 'A transmissão da tela terminou. Selecione Reconectar para continuar.');
      }
    });
    setStatus(current => current === 'live' && picture.current && attempt === 0 ? current : 'connecting'); setProblem(''); setWaiting('');
    stale.current = setTimeout(() => setStatus(current => current === 'live' ? 'lost' : current), STALE_MS);
    invoke('device.stream', { [field]: id, action: 'start', ...(attempt > 0 ? { retry: true } : {}) }).catch(error => {
      const { code, reason } = errorOf(error);
      setStatus('ended'); setProblem(reason ?? messageFor(code));
    });
    return () => {
      clearTimeout(stale.current); unsubscribe(); painter.postMessage({ type: 'stop' } satisfies MirrorIn);
      void invoke('device.stream', { [field]: id, action: 'stop' }).catch(() => {});
    };
  }, [field, id, streaming, attempt]);

  return { canvas, holder, meta, status, setStatus, problem, setProblem, waiting, interactive, dimensions, painted, setAttempt, shot };
}
