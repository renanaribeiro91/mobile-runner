import type { RegisteredProject } from '../types/free-space.types';

export const labelsOf = (items: unknown): Record<string, string> => Object.fromEntries((Array.isArray(items) ? items as RegisteredProject[] : [])
  .flatMap(item => item?.id && item.manifest?.displayName ? [[item.id, item.manifest.displayName]] : []));
