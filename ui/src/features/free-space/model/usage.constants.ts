import { CLEANUP_ITEMS } from '../../../../../src/shared/domain/values/disk-groups.constants.mjs';
import { hostIsMac } from '../../../shared/model/platform-labels';

export const ITEMS = CLEANUP_ITEMS.filter(item => item.id !== 'iphone' || hostIsMac);
export const GROUP_IDS = ITEMS.flatMap(item => item.groups);
