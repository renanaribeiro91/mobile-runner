import type { Session } from '../../../shared/state/types/session.types';
import type { LinkedView } from '../../../links/projects/types/session-links.types';
import type { StopAlsoItem } from './stop-also.types';

export type StopRequest = { id: string; label: string; recording: boolean; shared: boolean };
export type StopChoice = { hosts: string[]; exclusive: string[]; shared: string[] };
export type Props = { request: StopRequest | null; session?: Session; links: LinkedView[]; users: StopAlsoItem[]; onCancel: () => void; onConfirm: (choice: StopChoice) => void };
/** What is checked in the window opened by `request`. */
export type StopAsked = { request: StopRequest | null; providers: ReadonlySet<string>; hosts: ReadonlySet<string> };
