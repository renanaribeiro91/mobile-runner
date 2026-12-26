import { invoke } from '../../../../shared/runner/model/runner';
import { useState } from 'react';
import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { PlanItemAction } from '../../../../shared/runner/types/runner-error.types';

/** The button that fixes a plan item; stopping anything asks first, and `onDone` is where the screen verifies the plan again. */
export function PlanAction({ action, onDone, onStartProject }: { action: PlanItemAction; onDone(): void; onStartProject?(repositoryId: string): void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function run() {
    setBusy(true); setFailure('');
    try {
      if (action.kind === 'stop-session') await invoke('session.stop', { sessionId: action.sessionId });
      else if (action.kind === 'stop-port-owner') await invoke('process.stopPortOwner', { port: action.port, pid: action.pid });
      setAsking(false); onDone();
    } catch (error) { setAsking(false); setFailure(explain(error)); onDone(); }
    finally { setBusy(false); }
  }
  if (action.kind === 'start-project') return <button type="button" onClick={() => { onStartProject?.(action.repositoryId); onDone(); }}>{action.label}</button>;
  return <span className="plan-action">
    <button type="button" disabled={busy} onClick={() => setAsking(true)}>{action.label}</button>
    {failure && <span role="alert">{failure}</span>}
    <ConfirmDialog open={asking} title={`${action.label}?`} confirmLabel={action.label} onConfirm={() => { void run(); }} onCancel={() => setAsking(false)}>
      <p>{action.kind === 'stop-session' ? 'A sessão será parada.' : 'O programa será encerrado.'}</p>
      {action.kind === 'stop-session' && action.project && action.users?.map(user => <p key={user}>{user} fica sem {action.project}.</p>)}
    </ConfirmDialog>
  </span>;
}
