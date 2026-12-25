import type { Repository } from './repository.types';
import type { RequirementsFocus } from '../../requirements/model/prerequisites.types';
import type { Installer } from '../../requirements/model/install-tool.types';

export type Section = 'overview' | 'config' | 'variables';
export type Props = {
  selected: Repository; focus: RequirementsFocus | null; installer: Installer;
  onBack: () => void; onRemove: () => void; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void;
};
