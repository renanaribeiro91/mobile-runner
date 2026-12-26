import { CLEANUP_ITEMS } from '../../../../../src/shared/domain/values/size/disk-groups.constants.mjs';
import { hostIsMac } from '../../../shared/platforms/model/platform-labels';

export const ITEMS = CLEANUP_ITEMS.filter(item => item.id !== 'iphone' || hostIsMac);
/** How long a burst of session events is waited out before measuring again. */
export const BURST_MS = 1500;
export const GROUP_IDS = ITEMS.flatMap(item => item.groups);
