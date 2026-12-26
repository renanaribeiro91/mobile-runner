import type { PlanItemAction } from '../../../../shared/runner/types/runner-error.types';

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
function parse(action: Record<string, unknown> | null | undefined): PlanItemAction | null {
  if (!action || !isText(action.label)) return null;
  if (action.kind === 'start-project' && isText(action.repositoryId)) return { kind: action.kind, repositoryId: action.repositoryId, label: action.label };
  if (action.kind === 'stop-session' && isText(action.sessionId)) return { kind: action.kind, sessionId: action.sessionId, label: action.label,
    ...(isText(action.project) ? { project: action.project } : {}), ...(Array.isArray(action.users) ? { users: action.users.filter(isText) } : {}) };
  if (action.kind === 'stop-port-owner' && Number.isInteger(action.port) && Number.isInteger(action.pid))
    return { kind: action.kind, port: action.port as number, pid: action.pid as number, label: action.label };
  return null;
}

/** The fixes a plan item carries from the core (one `action`, or several in `actions`); what this screen does not know is dropped. */
export function planActionsOf(item: unknown): PlanItemAction[] {
  const { action, actions } = (item ?? {}) as { action?: Record<string, unknown>; actions?: unknown };
  return [action, ...(Array.isArray(actions) ? actions : [])].map(entry => parse(entry as Record<string, unknown> | undefined)).filter((entry): entry is PlanItemAction => entry !== null);
}
