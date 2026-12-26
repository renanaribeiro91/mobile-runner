import { ask, onRunner } from '../../../shared/runner/model/runner';
import { type InstallOperation } from '../../../../../src/contexts/installs/domain/install-operation.mjs';
import type { Snapshot, InstallAsk } from '../types/installs.types';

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
    const result = await ask<{ operations?: unknown }>('install.list');
    const merged = new Map(snapshot.operations.map(item => [item.id, item]));
    // An event that arrived while the list was on its way is newer than the list: the most recently updated copy of each operation wins.
    for (const item of Array.isArray(result.operations) ? result.operations.filter(isOperation) : []) if (!deleted.has(item.id) && (merged.get(item.id)?.updatedAt ?? '') <= item.updatedAt) merged.set(item.id, item);
    publish({ operations: [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), error: false, ready: true });
  } catch { publish({ error: true, ready: true }); }
}

/** Follows the installs from the first screen that shows them on. */
export function followInstalls() {
  if (subscribed) return;
  subscribed = true;
  onRunner('install.state', payload => { if (isOperation(payload)) upsert(payload); });
  onRunner('core.restarted', () => void reloadInstalls());
  void reloadInstalls();
}

/** Starts an install; the operation is back at once and then follows its own events. */
export async function startInstall(request: object): Promise<InstallOperation> {
  const { operation } = await ask<{ operation: InstallOperation }>('install.run', request);
  upsert(operation);
  return operation;
}

export async function cancelInstall(operationId: string) {
  const { operation } = await ask<{ operation: InstallOperation }>('install.cancel', { operationId });
  upsert(operation);
}

export const currentInstalls = () => snapshot;
export const watchInstalls = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export async function askInstall(request: object): Promise<InstallAsk> {
  const found = await ask<Partial<InstallAsk> | null>('install.match', request);
  if (typeof found?.key !== 'string' || (found.kind !== 'branch' && found.kind !== 'file') || !found.request) throw new Error('Invalid install request');
  return { key: found.key, kind: found.kind, request: found.request };
}

/** Forgets finished installs; one still running stays. */
export async function removeInstalls(operationIds: string[]) {
  const { removed } = await ask<{ removed: string[] }>('install.remove', { operationIds });
  for (const id of removed) deleted.add(id);
  publish({ operations: snapshot.operations.filter(item => !removed.includes(item.id)) });
}
