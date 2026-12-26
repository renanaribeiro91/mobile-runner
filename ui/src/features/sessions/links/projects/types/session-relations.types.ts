import type { LinkView } from './linked-projects.types';
import type { LinkSource } from '../../../shared/state/types/session.types';

export type Relations = { links: LinkView[]; usedBy: { id: string; label: string }[]; openSession: (id: string) => void; switchLink: (repositoryId: string, source: LinkSource) => void; relink: (repositoryId: string) => void; isRelinking: (repositoryId: string) => boolean };
