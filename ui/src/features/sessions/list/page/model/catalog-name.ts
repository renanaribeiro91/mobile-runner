import type { Entry } from '../types/use-project-names.types';

export const isEntry = (item: unknown): item is Entry => Boolean(item) && typeof (item as Entry).id === 'string';
