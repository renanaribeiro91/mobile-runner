import { invoke } from '../../../../shared/runner/model/runner';
import type { PrerequisiteLink, Action } from '../types/prerequisites.types';
import { planCodes } from '../constants/plan-checks.constants';

/** The catalog entry that says what to do about a plan check: a registry that does not answer is the network's matter, only a refusal is the token's. */
export const catalogCodeOf = (item: { id: string; code?: string }) => item.id === 'registry'
  ? (item.code === 'REGISTRY_AUTH_MISSING' ? 'REGISTRY_ACCESS_REQUIRED' : item.code === 'REGISTRY_UNREACHABLE' ? 'PROJECT_NETWORK_REQUIRED' : undefined) : planCodes[item.id] ?? (item.code === 'XCODE_REQUIRED' ? item.code : undefined);
let catalog: Promise<Map<string, PrerequisiteLink>> | null = null;
// Links come from the core catalog (prerequisite-catalog.mjs); the UI never hard-codes them.
export const load = () => catalog ??= (invoke('prerequisites.catalog', {}) as Promise<{ prerequisites: Action[] }>)
  .then(result => new Map(result.prerequisites.map(item => [item.code, { code: item.code, title: item.title, url: item.installUrl ?? item.configureUrl ?? null, instructions: item.instructions, installId: item.installId }])))
  .catch(error => { catalog = null; throw error; });
