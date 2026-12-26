import type { StageMap } from '../../../../../shared/stages/types/stages.types';

export type Entry = { id: string; manifest?: { displayName?: unknown; stages?: StageMap } };
