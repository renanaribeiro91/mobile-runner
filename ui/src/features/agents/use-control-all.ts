import { useEffect, useState } from 'react';
import { invoke } from '../../runner';
import { explain } from '../../runner-error';

/** The switch that turns the agent's control on in every session. */
export function useControlAll() {
  const [controlAll, setControlAll] = useState<boolean | null>(null);
  const [controlFailure, setControlFailure] = useState('');
  useEffect(() => { invoke('settings.get', {}).then(value => setControlAll((value as { agentControlAll?: boolean }).agentControlAll === true)).catch(() => setControlAll(false)); }, []);
  async function changeControlAll(on: boolean) {
    setControlAll(on); setControlFailure('');
    try { await invoke('settings.set', { agentControlAll: on }); } catch (error) { setControlAll(!on); setControlFailure(explain(error)); }
  }
  return { controlAll, controlFailure, changeControlAll };
}
