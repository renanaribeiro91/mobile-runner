import type { PrerequisiteLink } from '../../../requirements/tools/types/prerequisites.types';

/** One thing this computer needs, as the last check found it. */
export type Prerequisite = { id: string; status: string; message: string; code?: string; action?: string; what?: string; version?: string; optional?: boolean; prerequisite?: PrerequisiteLink };
