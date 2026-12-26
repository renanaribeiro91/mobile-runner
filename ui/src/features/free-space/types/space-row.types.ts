import type { CleanupItem } from '../../../../../src/shared/domain/values/size/disk-groups.constants.mjs';
import type { Measure, Kept } from './free-space.types';

export type Row = { item: CleanupItem; usage: Record<string, Measure>; kept: Kept[]; names: Record<string, string>; chosen: boolean; busy: boolean; onChoose: (id: string, on: boolean) => void };
