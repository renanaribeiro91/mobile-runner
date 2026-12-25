import type { ProjectNames } from '../hooks/use-project-names';

export type Names = Pick<ProjectNames, 'nameOf' | 'stagesOf'>;
