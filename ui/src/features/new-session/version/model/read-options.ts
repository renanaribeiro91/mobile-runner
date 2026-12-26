import type { Repository } from '../../choice/types/session-choice.types';
import type { VersionManifest, VersionOptions } from '../types/use-version-options.types';

/** An answer without environments says nothing about this version: what registration saw stands. */
export function readOptions(key: string, registered: Repository, result: unknown): VersionOptions {
  const found = result as (VersionManifest & Omit<VersionOptions, 'key' | 'manifest'>) | null;
  if (!found?.stages) return { key, manifest: registered.manifest };
  const { contract, noConfiguration, unreadable } = found;
  return { key, manifest: found, ...(contract ? { contract } : {}), ...(noConfiguration ? { noConfiguration } : {}), ...(unreadable ? { unreadable } : {}) };
}
