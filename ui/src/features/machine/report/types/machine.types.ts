import type { PrerequisiteLink } from '../../../requirements/tools/types/prerequisites.types';

/** A newer version of something this computer already has; without `installId` it cannot be brought from here and `note` says why. */
export type ToolUpdate = { id: string; current: string; latest: string; installId?: string; note?: string };
/** The projects that differ from a tool here, said in one line and listed for who opens it. */
export type ProjectsNote = { summary: string; guide?: string; groups: { text: string; names: string[] }[] };
/** One thing this computer needs, as the last check found it. */
export type Prerequisite = { id: string; status: string; message: string; code?: string; action?: string; what?: string; version?: string; optional?: boolean; prerequisite?: PrerequisiteLink; projects?: ProjectsNote };
