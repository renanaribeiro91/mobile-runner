import { useEffect, useState } from 'react';
import type { AgentActivity } from './agent-commands';

const read = (value: unknown): AgentActivity => { const found = value as Partial<AgentActivity> | null; return { active: found?.active === true, sessions: Array.isArray(found?.sessions) ? found.sessions : [] }; };

/** What the agent is doing now, read once and then pushed by the core when it starts or stops (never polled). */
export function useAgentActivity(): AgentActivity {
  const [activity, setActivity] = useState<AgentActivity>({ active: false, sessions: [] });
  useEffect(() => {
    let pushed = false;
    let live = true;
    const unsubscribe = window.runner.on(message => { if (message.event === 'agents.activity') { pushed = true; setActivity(read(message.payload)); } });
    void window.runner.invoke('agents.activity', {}).then(value => { if (live && !pushed) setActivity(read(value)); }, () => {});
    return () => { live = false; unsubscribe(); };
  }, []);
  return activity;
}
