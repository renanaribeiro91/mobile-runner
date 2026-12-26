import type { RowView } from '../../facts/types/session-facts.types';
import type { Session } from '../../../shared/state/types/session.types';
import type { Relations } from '../../../links/projects/types/session-relations.types';

export type WorkspaceProps = { row: RowView; choices: { id: string; text: string }[]; pick: (id: string) => void; showAll: () => void; session: Session; label: string; stage: string; active: boolean; errorsRequest: boolean; onErrorsShown: () => void;
  stopping: boolean; rerunning: boolean; revealing: boolean; relations: Relations; onAskStop: (extra: { recording: boolean }) => void; onRetryStop: () => void; onRerun: () => void; onReveal: () => void; showErrors: () => void };
