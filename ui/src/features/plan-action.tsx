import { useState } from 'react';
import { ConfirmDialog } from './confirm';
import { errorOf, messageFor, type PlanItemAction } from '../runner-error';

/** The button that fixes a plan item; stopping anything asks first, and `onDone` is where the screen verifies the plan again. */
type OpenVariables = Extract<PlanItemAction, { kind: 'open-variables' }>;

export function PlanAction({ action, onDone, onStartProject, onOpenVariables }: { action: PlanItemAction; onDone(): void; onStartProject?(repositoryId: string): void;
  onOpenVariables?(action: OpenVariables): void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function run() {
    setBusy(true); setFailure('');
    try {
      if (action.kind === 'stop-session') await window.runner.invoke('session.stop', { sessionId: action.sessionId });
      else if (action.kind === 'stop-port-owner') await window.runner.invoke('process.stopPortOwner', { port: action.port, pid: action.pid });
      setAsking(false); onDone();
    } catch (error) { setAsking(false); setFailure(messageFor(errorOf(error).code)); onDone(); }
    finally { setBusy(false); }
  }
  if (action.kind === 'open-variables') return <button type="button" onClick={() => onOpenVariables?.(action)}>{action.label}</button>;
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

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
function parse(action: Record<string, unknown> | null | undefined): PlanItemAction | null {
  if (!action || !isText(action.label)) return null;
  if (action.kind === 'start-project' && isText(action.repositoryId)) return { kind: action.kind, repositoryId: action.repositoryId, label: action.label };
  if (action.kind === 'stop-session' && isText(action.sessionId)) return { kind: action.kind, sessionId: action.sessionId, label: action.label,
    ...(isText(action.project) ? { project: action.project } : {}), ...(Array.isArray(action.users) ? { users: action.users.filter(isText) } : {}) };
  if (action.kind === 'stop-port-owner' && Number.isInteger(action.port) && Number.isInteger(action.pid))
    return { kind: action.kind, port: action.port as number, pid: action.pid as number, label: action.label };
  if (action.kind === 'open-variables' && isText(action.repositoryId) && isText(action.environment))
    return { kind: action.kind, repositoryId: action.repositoryId, environment: action.environment, ...(isText(action.key) ? { key: action.key } : {}), label: action.label };
  return null;
}

/** The fixes a plan item carries from the core (one `action`, or several in `actions`); what this screen does not know is dropped. */
export function planActionsOf(item: unknown): PlanItemAction[] {
  const { action, actions } = (item ?? {}) as { action?: Record<string, unknown>; actions?: unknown };
  return [action, ...(Array.isArray(actions) ? actions : [])].map(entry => parse(entry as Record<string, unknown> | undefined)).filter((entry): entry is PlanItemAction => entry !== null);
}
