import { since } from './commit-age';
import type { RefInfo } from '../types/git-refs.types';
import type { RefOption } from '../types/use-ref-search.types';

export const optionOf = (item: RefInfo): RefOption => ({ value: item.name, label: item.name, detail: `${item.subject} · ${since(item.committedAt)}` });
