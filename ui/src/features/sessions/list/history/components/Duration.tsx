import type { RowView } from '../../../workspace/facts/types/session-facts.types';
import { useDuration } from '../../../shared/time/hooks/use-duration';

/** The only part of a row the 1 s clock redraws. */
export function Duration({ row, live }: { row: Pick<RowView, 'createdAt' | 'updatedAt' | 'ended'>; live: boolean }) {
  return <span className="session-duration">{useDuration(row, live)}</span>;
}
