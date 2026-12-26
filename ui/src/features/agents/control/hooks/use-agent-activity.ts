import { invoke, onRunner } from '../../../../shared/runner/model/runner';
import { useEffect, useState } from 'react';
import type { AgentActivity } from '../../connection/types/agent-commands.types';

const read = (value: unknown): AgentActivity => { const found = value as Partial<AgentActivity> | null; return { active: found?.active === true, sessions: Array.isArray(found?.sessions) ? found.sessions : [] }; };

/** What the agent is doing now, read once and then pushed by the core when it starts or stops (never polled). */
export function useAgentActivity(): AgentActivity {
  const [activity, setActivity] = useState<AgentActivity>({ active: false, sessions: [] });
  useEffect(() => {
    let pushed = false;
    let live = true;
    const unsubscribe = onRunner('agents.activity', payload => { pushed = true; setActivity(read(payload)); });
    void invoke('agents.activity', {}).then(value => { if (live && !pushed) setActivity(read(value)); }, () => {});
    return () => { live = false; unsubscribe(); };
  }, []);
  return activity;
}
