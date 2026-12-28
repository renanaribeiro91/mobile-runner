import { useCallback, useEffect, useState } from 'react';
import { useRunner } from '../../../../shared/runner/hooks/use-runner';
import { ask } from '../../../../shared/runner/model/runner';
import { useBackoffPoll } from '../../shared/polling/hooks/use-backoff-poll';
import type { Usage } from '../types/usage.types';

/** What the agents spent on the session: read when it opens and at each thing an agent does on it, and every two seconds with its tab in front, since the last answer comes after the last action. */
export function useUsage(sessionId: string, watching: boolean): Usage | null {
  const [read, setRead] = useState<{ of: string; usage: Usage } | null>(null);
  const load = useCallback(() => ask<Usage>('session.usage', { sessionId }).then(usage => setRead({ of: sessionId, usage })), [sessionId]);
  useEffect(() => { load().catch(() => {}); }, [load]);
  useRunner('usage.changed', payload => { if ((payload as { sessionId?: string } | undefined)?.sessionId === sessionId) load().catch(() => {}); });
  useBackoffPoll(load, watching);
  return read?.of === sessionId ? read.usage : null;
}
