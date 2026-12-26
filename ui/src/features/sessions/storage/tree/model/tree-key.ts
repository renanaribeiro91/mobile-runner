import type { Kind } from '../../table/types/storage.types';

export const keyOf = (kind: Kind, database: string) => `${kind}\n${database}`;
