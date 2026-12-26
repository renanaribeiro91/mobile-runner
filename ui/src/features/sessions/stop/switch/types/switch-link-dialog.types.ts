import type { LinkSource } from '../../../shared/state/types/session.types';

export type LinkSwitch = { sessionId: string; repositoryId: string; label: string; source: LinkSource };
