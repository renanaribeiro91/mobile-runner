import type { Repository } from '../../choice/types/session-choice.types';

export const isRepository = (item: unknown): item is Repository => {
  const { id, manifest } = (item ?? {}) as Partial<Repository>;
  return typeof id === 'string' && Boolean(manifest) && typeof manifest?.displayName === 'string' &&
    typeof manifest.stages === 'object' && typeof manifest.platforms === 'object' && Array.isArray(manifest.variants);
};
export const isBroken = (item: unknown) => Boolean(item && typeof item === 'object' && 'problem' in item);
