import type { Session } from '../../../shared/state/types/session.types';

export type Props = { session: Session; identity: string; running: boolean; stopping: boolean; rerunning: boolean; revealing: boolean; powerOff?: () => void; gathering: boolean; onTicket: () => void;
  onStop: () => void; onRetryStop: () => void; onRerun: () => void; onReveal: () => void; onCopy: (address: string) => void };
