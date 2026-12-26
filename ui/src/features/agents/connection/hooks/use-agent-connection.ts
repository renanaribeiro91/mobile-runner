import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { useBusy } from '../../../../shared/feedback/components/busy';
import { REFRESH_MS } from '../../overview/constants/agents.constants';
import type { AgentState } from '../types/agent-commands.types';
import type { CopilotoState } from '../../copiloto/types/copiloto.types';

/** Claude Code and the Copiloto on this computer, checked again while the tab is in front. */
export function useAgentConnection() {
  const [agents, setAgents] = useState<AgentState[] | null>(null);
  const [failure, setFailure] = useState('');
  const [stepFailure, setStepFailure] = useState('');
  const [copiloto, setCopiloto] = useState<CopilotoState | null>(null);
  const { busy, run } = useBusy();
  const checking = useRef(false);
  // The CLI check can outlast the interval: the next round waits for the one in progress.
  const refresh = useCallback(async () => {
    if (document.visibilityState !== 'visible' || checking.current) return;
    checking.current = true;
    const status = invoke('agents.status', {}).then(result => { setAgents((result as { agents: AgentState[] }).agents); setFailure(''); })
      .catch(error => setFailure(explain(error)));
    const plugin = invoke('copiloto.status', {}).then(result => setCopiloto(result as CopilotoState)).catch(() => setCopiloto(previous => previous ?? { available: false, state: 'unknown' }));
    await Promise.all([status, plugin]);
    checking.current = false;
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [refresh]);

  const change = (agent: AgentState['agent'], channel: 'agents.connect' | 'agents.disconnect') => run(async () => {
    setStepFailure('');
    try {
      const updated = await invoke(channel, { agent }) as AgentState;
      setAgents(previous => previous?.map(item => item.agent === agent ? updated : item) ?? null);
    } catch (error) { setStepFailure(explain(error)); }
  });
  return { agent: agents?.[0], checked: Boolean(agents && copiloto), failure, stepFailure, copiloto, setCopiloto, working: busy, change };
}
