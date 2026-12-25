import type { Session } from '../../shared/model/session.types';
import type { LinkedView } from '../../links/model/session-links.types';
import type { StopAlsoItem } from './stop-also.types';

export type StopRequest = { id: string; label: string; recording: boolean; shared: boolean };
export type StopChoice = { hosts: string[]; exclusive: string[]; shared: string[] };
export type Props = { request: StopRequest | null; session?: Session; links: LinkedView[]; users: StopAlsoItem[]; onCancel: () => void; onConfirm: (choice: StopChoice) => void };
