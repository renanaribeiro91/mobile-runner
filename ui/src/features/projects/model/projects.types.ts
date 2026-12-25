import type { RequirementsFocus } from '../../requirements/model/prerequisites.types';
import type { Installer } from '../../requirements/model/install-tool.types';

export type Props = { focus: RequirementsFocus | null; installer: Installer; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void };
