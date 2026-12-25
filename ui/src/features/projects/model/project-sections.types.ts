import type { StageMap } from '../../../shared/model/stages.types';

export type Overview = { id: string; checkoutPath: string; manifest: { displayName: string; stages: StageMap; platforms: Record<string, object | null> } };
