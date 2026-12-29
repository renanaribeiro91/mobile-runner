import { invoke, onRunner } from '../../../../shared/runner/model/runner';
import { useEffect, useRef, useState } from 'react';
import { useWindowVisible } from '../../../../shared/window/hooks/use-window-visible';
import { errorOf, messageFor } from '../../../../shared/runner/model/runner-error';
import type { MirrorIn } from '../types/screen-worker.types';
import { AWAY_MS } from '../constants/use-live-screen.constants.ts';
import type { ScreenTarget, ScreenEvent, Size, StreamState } from '../types/use-live-screen.types';
import { useScreenPainter } from './use-screen-painter';
import { validSize, endReason } from '../model/screen-event';
import { useInView } from './use-in-view';
import { useStaysOn } from './use-stays-on';

/** The live picture of one device: every screen that shows a phone draws it through here. It streams only while it is on screen, or while `keep` (a recording, a request of the agent) holds it. */
export function useLiveScreen(target: ScreenTarget, { keep = false }: { keep?: boolean } = {}) {
  const field = 'sessionId' in target ? 'sessionId' : 'deviceId';
  const id = 'sessionId' in target ? target.sessionId : target.deviceId;
  const holder = useRef<HTMLDivElement>(null);
  const meta = useRef<(Size & { interactive: boolean }) | null>(null);
  const [stream, setStream] = useState<StreamState>({ problem: '', waiting: '', guide: null, interactive: false, dimensions: null });
  const note = (found: Partial<StreamState>) => setStream(current => ({ ...current, ...found }));
  const [attempt, setAttempt] = useState(0);
  const shown = useWindowVisible();
  const visible = useInView(holder);
  // Another tab, a minimized or covered window: a short leave keeps the picture running. Pages hidden for longer cost no device or CPU time, and a recording never freezes on the last frame.
  const streaming = useStaysOn(visible && shown, AWAY_MS) || keep;
  const { canvas, worker, picture, fade, status, setStatus, painted, shot } = useScreenPainter(id);

  // `attempt` re-opens the stream when the user clicks Reconectar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs e setters são os mesmos em todo render.
  useEffect(() => {
    if (!streaming) return;
    const painter = worker.current; if (!painter) return;
    // Coming back asks for a new key frame: starting the stream again makes the device send one, and the picture is repainted once.
    painter.postMessage({ type: 'start' } satisfies MirrorIn);
    const unsubscribe = onRunner('device.screen', payload => {
      const event = payload as unknown as ScreenEvent;
      if (event?.[field] !== id) return;
      if (event.kind === 'meta' && validSize(event)) {
        const dimensions = { width: event.width, height: event.height }, interactive = event.interactive === true;
        painter.postMessage({ type: 'cut', cut: event.cut ?? null } satisfies MirrorIn);
        meta.current = { ...dimensions, interactive };
        // A picture that arrives another way (the cable plugged in) leaves nothing to be done on the device.
        note({ dimensions, interactive, guide: null });
      } else if (event.kind === 'video' && event.data) {
        painter.postMessage({ type: 'video', key: event.key === true, past: event.past === true, data: event.data } satisfies MirrorIn, [event.data.buffer]);
      } else if (event.kind === 'image' && event.data) {
        painter.postMessage({ type: 'image', data: event.data } satisfies MirrorIn, [event.data.buffer]);
      } else if (event.kind === 'wait' && event.text) {
        note({ waiting: event.text }); setStatus(current => current === 'lost' ? 'connecting' : current);
      } else if (event.kind === 'hint') {
        // The person has to start it on the device: what was on screen is over, and the next video opens as a new one.
        if (event.guide) { painter.postMessage({ type: 'start' } satisfies MirrorIn); setStatus('connecting'); }
        note({ guide: event.guide ?? null });
      } else if (event.kind === 'lost') {
        painter.postMessage({ type: 'start' } satisfies MirrorIn);
        fade(event.text ? 0 : undefined); note({ waiting: event.text ?? '' });
      } else if (event.kind === 'end') {
        setStatus('ended'); note({ problem: endReason(event) });
      }
    });
    setStatus(current => current === 'live' && picture.current && attempt === 0 ? current : 'connecting'); note({ problem: '', waiting: '', guide: null });
    fade();
    invoke('device.stream', { [field]: id, action: 'start', ...(attempt > 0 ? { retry: true } : {}) }).catch(error => {
      const { code, reason } = errorOf(error);
      setStatus('ended'); note({ problem: reason ?? messageFor(code) });
    });
    return () => {
      unsubscribe(); painter.postMessage({ type: 'stop' } satisfies MirrorIn);
      void invoke('device.stream', { [field]: id, action: 'stop' }).catch(() => {});
    };
  }, [field, id, streaming, attempt]);

  return { canvas, holder, meta, status, setStatus, ...stream, setProblem: (problem: string) => note({ problem }), painted, setAttempt, shot };
}
