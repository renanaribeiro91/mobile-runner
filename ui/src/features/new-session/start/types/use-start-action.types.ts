import type { useInstallFile } from '../../install/hooks/use-install-file';
import type { useTargetDevices } from '../../devices/hooks/use-target-devices';
import type { useLinkedProjects } from '../../linked/hooks/use-linked-projects';
import type { useProjectOptions } from '../../project/hooks/use-project-options';
import type { useRegisteredProjects } from '../../project/hooks/use-registered-projects';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';

export type Deps = {
  active: boolean; choice: SessionChoice; projects: ReturnType<typeof useRegisteredProjects>; version: ReturnType<typeof useProjectOptions>;
  linked: ReturnType<typeof useLinkedProjects>; target: ReturnType<typeof useTargetDevices>; installFile: ReturnType<typeof useInstallFile>;
  onOpen?: (id: string) => void; onStarted?: () => void;
};
