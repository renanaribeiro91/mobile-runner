import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import type { RequirementsFocus } from '../../../requirements/tools/types/prerequisites.types';

export type Props = {
  installer?: Installer; active?: boolean; choose?: { id: string; request: number }; onStarted?: () => void; onOpen?: (id: string) => void;
  onPrerequisites?: (version?: string) => void; onRequirements?: (focus: RequirementsFocus) => void; onOpenGuide?: (file: string) => void;
};
