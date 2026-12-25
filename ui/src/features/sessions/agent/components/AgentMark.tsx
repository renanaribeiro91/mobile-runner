import { onRunner } from '../../../../shared/runner/runner';
import { useEffect, useState } from 'react';

type Rect = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
export type Mark = { id: number; rect?: Rect; at?: Point; screen: { w: number; h: number } };
const SHOWN_MS = 1000;
const ASPECT_TOLERANCE = 0.05;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const rectOf = (value: unknown): Rect | undefined => {
  const rect = value as Rect | undefined;
  return rect && [rect.x, rect.y, rect.w, rect.h].every(isNumber) && rect.w > 0 && rect.h > 0 ? rect : undefined;
};
const pointOf = (value: unknown): Point | undefined => {
  const point = value as Point | undefined;
  return point && isNumber(point.x) && isNumber(point.y) ? point : undefined;
};

/** What the agent just touched on this session's device, for as long as it takes to look: the picture outlines it and lets go. */
export function useAgentMark(sessionId: string): Mark | null {
  const [mark, setMark] = useState<Mark | null>(null);
  useEffect(() => {
    let count = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onRunner('device.activity', payload => {
      const event = payload as unknown as { sessionId?: string; target?: { rect?: unknown }; at?: unknown; screen?: { w?: unknown; h?: unknown } } | undefined;
      if (event?.sessionId !== sessionId) return;
      const rect = rectOf(event.target?.rect);
      const at = rect ? undefined : pointOf(event.at);
      const { w, h } = event.screen ?? {};
      if (!isNumber(w) || !isNumber(h) || w <= 0 || h <= 0 || (!rect && !at)) return;
      clearTimeout(timer);
      setMark({ id: ++count, rect, at, screen: { w, h } });
      timer = setTimeout(() => setMark(null), SHOWN_MS);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [sessionId]);
  return mark;
}

/** Drawn over the picture in the device's own coordinates, with the same fit as the picture; when the picture is not the device's screen (a window with a border) it draws nothing rather than a wrong place. */
export function AgentMark({ mark, aspect }: { mark: Mark | null; aspect?: number }) {
  if (!mark) return null;
  const { rect, at, screen } = mark;
  if (aspect && Math.abs(aspect - screen.w / screen.h) > ASPECT_TOLERANCE * aspect) return null;
  const shape = (className: string) => rect
    ? <rect className={className} x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={4} />
    : <circle className={className} cx={at!.x} cy={at!.y} r={Math.round(Math.max(screen.w, screen.h) * 0.03)} />;
  return <svg key={mark.id} className="agent-mark" viewBox={`0 0 ${screen.w} ${screen.h}`} preserveAspectRatio="xMidYMid meet" data-kind={rect ? 'rect' : 'point'} data-testid="agent-mark" aria-hidden="true">
    {shape('agent-mark-halo')}{shape('agent-mark-line')}
  </svg>;
}
