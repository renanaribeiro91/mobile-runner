import { useEffect, useRef, useState } from 'react';
import type { MirrorIn, MirrorOut } from '../model/screen-worker.types';
import type { ScreenStatus, Size } from '../model/use-live-screen.types';

/** The worker that owns the canvas: what was painted, what the picture's state is and how to take a still of it. */
export function useScreenPainter(id: string) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<ScreenStatus>('connecting');
  const [painted, setPainted] = useState<Size | null>(null);
  // The last picture stays on the canvas while the window is away: coming back shows it at once and the live image replaces it, with no "opening" screen in between.
  const picture = useRef(false);
  const stale = useRef<ReturnType<typeof setTimeout>>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another device starts without a picture.
  useEffect(() => { picture.current = false; }, [id]);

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

  return { canvas, worker, picture, stale, status, setStatus, painted, shot };
}
