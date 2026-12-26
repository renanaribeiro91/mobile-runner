import { useEffect, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';

/** Whether the agent may touch and type, in every session where the person did not choose otherwise. */
export function useAgentPermission() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [permissionFailure, setPermissionFailure] = useState('');
  useEffect(() => { invoke('settings.get', {}).then(value => setAllowed((value as { agentMayAct: boolean }).agentMayAct)).catch(error => { setAllowed(false); setPermissionFailure(explain(error)); }); }, []);
  async function changePermission(on: boolean) {
    setAllowed(on); setPermissionFailure('');
    try { await invoke('settings.set', { agentMayAct: on }); } catch (error) { setAllowed(!on); setPermissionFailure(explain(error)); }
  }
  return { allowed, permissionFailure, changePermission };
}
