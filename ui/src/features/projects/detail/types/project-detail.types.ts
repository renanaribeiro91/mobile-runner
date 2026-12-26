import type { Repository } from '../../list/types/repository.types';
import type { RequirementsFocus } from '../../../requirements/tools/types/prerequisites.types';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';

export type Section = 'overview' | 'config' | 'variables';
export type Props = {
  selected: Repository; focus: RequirementsFocus | null; installer: Installer;
  onBack: () => void; onRemove: () => void; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void;
};
export type Place = { section: Section; stage: string; key?: string };
export type Environment = { id: string; label: string };
