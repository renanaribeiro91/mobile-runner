import type { Item } from '../../../reading/types/log-model.types';
import type { Sort } from '../../sort/types/log-sort.types';
import type { RefObject } from 'react';

export type Options = { items: Item[]; visible: boolean; /** Whether the first read brought the whole window. */ complete: boolean; sorted: boolean; sort: Sort; reading: RefObject<() => boolean>; clearNew: () => void; showLatest: () => void };
