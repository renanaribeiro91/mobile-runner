import type { StageMap } from '../../../../shared/model/stages.types';

export type Entry = { id: string; manifest?: { displayName?: unknown; stages?: StageMap } };
