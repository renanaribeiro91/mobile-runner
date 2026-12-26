import { invoke, onRunner } from '../../../../shared/runner/model/runner';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useWindowVisible } from '../../../../shared/window/hooks/use-window-visible';
import { errorOf, messageFor } from '../../../../shared/runner/model/runner-error';
import type { MirrorIn } from '../types/screen-worker.types';
import { MAX_PIXELS, STALE_MS } from '../constants/use-live-screen.constants.ts';
import type { ScreenTarget, ScreenEvent, Size } from '../types/use-live-screen.types';
import { useScreenPainter } from './use-screen-painter';

const validSize = (event: ScreenEvent): event is ScreenEvent & Size => [event.width, event.height].every(value => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_PIXELS);
const endReason = (event: ScreenEvent) => event.reason ? `${messageFor(event.reason)}${event.detail ? ` Motivo: ${event.detail}.` : ''}` : 'A transmissão da tela terminou. Selecione Reconectar para continuar.';

/** True once the element has any part of it in view. */
function useInView(node: RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!node.current) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [node]);
  return inView;
}

/** The live picture of one device: every screen that shows a phone draws it through here. It streams only while it is on screen, or while `keep` (a recording, a request of the agent) holds it. */
export function useLiveScreen(target: ScreenTarget, { keep = false }: { keep?: boolean } = {}) {
  const field = 'sessionId' in target ? 'sessionId' : 'deviceId';
  const id = 'sessionId' in target ? target.sessionId : target.deviceId;
  const holder = useRef<HTMLDivElement>(null);
  const meta = useRef<(Size & { interactive: boolean }) | null>(null);
  const [problem, setProblem] = useState('');
  const [waiting, setWaiting] = useState('');
  const [interactive, setInteractive] = useState(false);
  const [dimensions, setDimensions] = useState<Size | null>(null);
  const [attempt, setAttempt] = useState(0);
  const shown = useWindowVisible();
  const visible = useInView(holder);
  // Hidden pages cost no device or CPU time, and a recording never freezes on the last frame.
  const streaming = (visible && shown) || keep;
  const { canvas, worker, picture, stale, status, setStatus, painted, shot } = useScreenPainter(id);

  // `attempt` re-opens the stream when the user clicks Reconectar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs e setters de useScreenPainter são os mesmos em todo render.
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
        setStatus('ended'); setProblem(endReason(event));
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
