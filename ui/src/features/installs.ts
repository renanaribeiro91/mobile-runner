import { useEffect, useSyncExternalStore } from 'react';
import { CANCELLABLE_STATES, isActive, metBy, type InstallOperation } from '../../../src/contexts/installs/domain/install-operation.mjs';

export type { InstallOperation };
export { CANCELLABLE_STATES, isActive, metBy };

export const installLabels: Record<string, [string, string | undefined]> = {
  QUEUED: ['Aguardando', 'warn'], PREPARING: ['Preparando', 'warn'], BUILDING: ['Gerando', 'warn'], INSTALLING: ['Instalando', 'warn'], VALIDATING: ['Validando', 'warn'],
  DONE: ['Concluído', 'ok'], FAILED: ['Falhou', 'danger'], CANCELLED: ['Cancelado', undefined], UNKNOWN: ['Desconhecido', 'warn'],
};
/** What the person sees as the install's state: a finished install that did not stay open says so. */
export const installStatus = (operation: Pick<InstallOperation, 'state' | 'warning' | 'cleanupFailed'>): [string, string | undefined] =>
  operation.state === 'DONE' && (operation.warning || operation.cleanupFailed) ? ['Concluído', 'warn'] : installLabels[operation.state] ?? [operation.state, undefined];
/** The code of the note an install carries: a warning once it ended, the error when it failed. */
export const installNote = (operation: InstallOperation) => operation.state === 'DONE' || operation.state === 'UNKNOWN' ? operation.warning : operation.error;

type Snapshot = { operations: InstallOperation[]; error: boolean; ready: boolean };
let snapshot: Snapshot = { operations: [], error: false, ready: false };
const listeners = new Set<() => void>();
let subscribed = false;
/** Installs the person deleted: a list that was already on its way when they went must not bring them back. */
const deleted = new Set<string>();

const publish = (next: Partial<Snapshot>) => { snapshot = { ...snapshot, ...next }; for (const listener of listeners) listener(); };
const upsert = (operation: InstallOperation) => publish({ operations: [operation, ...snapshot.operations.filter(item => item.id !== operation.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
const isOperation = (value: unknown): value is InstallOperation => Boolean(value) && typeof (value as InstallOperation).id === 'string' && typeof (value as InstallOperation).state === 'string';

export async function reloadInstalls() {
  try {
    const result = await window.runner.invoke('install.list', {}) as { operations?: unknown };
    const merged = new Map(snapshot.operations.map(item => [item.id, item]));
    // An event that arrived while the list was on its way is newer than the list: the most recently updated copy of each operation wins.
    for (const item of Array.isArray(result.operations) ? result.operations.filter(isOperation) : []) if (!deleted.has(item.id) && (merged.get(item.id)?.updatedAt ?? '') <= item.updatedAt) merged.set(item.id, item);
    publish({ operations: [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), error: false, ready: true });
  } catch { publish({ error: true, ready: true }); }
}

function listen() {
  if (subscribed) return;
  subscribed = true;
  window.runner.on(message => { if (message.event === 'install.state' && isOperation(message.payload)) upsert(message.payload); else if (message.event === 'core.restarted') void reloadInstalls(); });
  void reloadInstalls();
}

/** Starts an install; the operation is back at once and then follows its own events. */
export async function startInstall(request: object): Promise<InstallOperation> {
  const { operation } = await window.runner.invoke('install.run', request) as { operation: InstallOperation };
  upsert(operation);
  return operation;
}

export async function cancelInstall(operationId: string) {
  const { operation } = await window.runner.invoke('install.cancel', { operationId }) as { operation: InstallOperation };
  upsert(operation);
}

export function useInstalls() {
  useEffect(listen, []);
  return useSyncExternalStore(callback => { listeners.add(callback); return () => { listeners.delete(callback); }; }, () => snapshot);
}

/** The request as the core resolves it (device, key), read once per choice: what the install in progress and the last one are derived from, in the list the screen already follows. */
export type InstallAsk = Pick<InstallOperation, 'key' | 'kind' | 'request'>;
export async function askInstall(request: object): Promise<InstallAsk> {
  const found = await window.runner.invoke('install.match', request) as Partial<InstallAsk> | null;
  if (typeof found?.key !== 'string' || (found.kind !== 'branch' && found.kind !== 'file') || !found.request) throw new Error('Invalid install request');
  return { key: found.key, kind: found.kind, request: found.request };
}

/** Forgets finished installs; one still running stays. */
export async function removeInstalls(operationIds: string[]) {
  const { removed } = await window.runner.invoke('install.remove', { operationIds }) as { removed: string[] };
  for (const id of removed) deleted.add(id);
  publish({ operations: snapshot.operations.filter(item => !removed.includes(item.id)) });
}
