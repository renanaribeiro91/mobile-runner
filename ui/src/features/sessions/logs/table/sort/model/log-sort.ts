import { httpParts } from '../../../reading/model/log-model';
import type { Item, Line } from '../../../reading/types/log-model.types';
import type { Sort } from '../types/log-sort.types';

const durationOf = (line: Item & { kind: 'line' }) => Number(httpParts(line.line.members[0])?.ms ?? NaN);
/** The lines in the order asked for, flat (steps would hide lines): by time, or requests by duration with the ones without a duration last. */
export function sortedItems(lines: Line[], { key, dir }: Sort): Item[] {
  const flat = lines.map(line => ({ kind: 'line' as const, key: line.key, line, nested: false, depth: 0 }));
  if (key === 'time') return dir === 'desc' ? flat.reverse() : flat;
  const sign = dir === 'desc' ? -1 : 1;
  return flat.sort((a, b) => { const x = durationOf(a), y = durationOf(b); return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : 1) : Number.isNaN(y) ? -1 : sign * (x - y); });
}
export const nextSort = (current: Sort, key: Sort['key']): Sort => key === 'time' ? { key, dir: current.key === 'time' && current.dir === 'asc' ? 'desc' : 'asc' }
  : current.key === 'duration' ? (current.dir === 'desc' ? { key, dir: 'asc' } : { key: 'time', dir: 'asc' }) : { key, dir: 'desc' };
export const byArrival = ({ key, dir }: Sort) => key === 'time' && dir === 'asc';
