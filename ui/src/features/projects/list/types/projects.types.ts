import type { RequirementsFocus } from '../../../requirements/tools/types/prerequisites.types';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';

export type Props = { focus: RequirementsFocus | null; installer: Installer; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void };
