import { ASPECT_TOLERANCE } from '../constants/agent-mark.constants.ts';
import type { Mark } from '../types/agent-mark.types';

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
