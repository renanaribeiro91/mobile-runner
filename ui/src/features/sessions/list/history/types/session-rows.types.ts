import type { ProjectNames } from '../../page/hooks/use-project-names';

export type Names = Pick<ProjectNames, 'nameOf' | 'stagesOf'>;
