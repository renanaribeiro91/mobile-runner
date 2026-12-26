import { platformLabels } from '../../../../../shared/platforms/model/platform-labels';
import type { RowView } from '../types/session-facts.types';

export const platformName = (platform: string) => platformLabels[platform] ?? platform;
/** The text a screen reader gets for an item: the fields in one sentence. */
export const spoken = (row: RowView) => [row.label, row.version, row.code, row.stage, row.variant, platformName(row.platform)].filter(Boolean).join(', ');
