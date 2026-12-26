import type { Repository } from '../../choice/types/session-choice.types';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';
import type { ProjectOptions } from '../hooks/use-project-options';
import type { RequirementsFocus } from '../../../requirements/tools/types/prerequisites.types';

export type Props = { projects: { repositories: Repository[]; failure: string; loading: boolean }; choice: SessionChoice; version: ProjectOptions; onRequirements?: (focus: RequirementsFocus) => void; onOpenGuide?: (file: string) => void };
