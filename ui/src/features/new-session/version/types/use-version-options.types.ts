import type { Repository, ContractOptions } from '../../choice/types/session-choice.types';

export type VersionManifest = Pick<Repository['manifest'], 'stages' | 'platforms' | 'variants'>;
export type VersionOptions = { key: string; manifest: VersionManifest; contract?: ContractOptions; noConfiguration?: boolean; unreadable?: string };
export type Options = { active: boolean; registered?: Repository; sourceMode: string; ref: string; validRef: boolean; typed: boolean; onChanged: () => void };
