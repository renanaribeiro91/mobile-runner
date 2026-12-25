import type { LinkSource } from '../../shared/model/session.types';

export type LinkSwitch = { sessionId: string; repositoryId: string; label: string; source: LinkSource };
