import { onRunner } from '../../../../../shared/runner/model/runner';
import { useEffect, useState } from 'react';
import { SHOWN_MS } from '../constants/agent-mark.constants.ts';
import type { Mark } from '../types/agent-mark.types';
import { isNumber, rectOf, pointOf } from '../model/mark-shape';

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
