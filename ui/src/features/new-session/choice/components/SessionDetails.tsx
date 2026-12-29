import { DeviceField } from '../../devices/components/DeviceField';
import type { useTargetDevices } from '../../devices/hooks/use-target-devices';
import { InstallFile } from '../../install/components/InstallFile';
import type { useInstallFile } from '../../install/hooks/use-install-file';
import type { useLinkedProjects } from '../../linked/hooks/use-linked-projects';
import type { useProjectOptions } from '../../project/hooks/use-project-options';
import type { SessionChoice } from '../hooks/use-session-choice';
import { isNative } from '../model/session-choice';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import { LinkedProjectRows } from '../../linked/components/LinkedProjectRows';
import { VersionFields } from '../../version/components/VersionFields';

/** "Detalhes": only what the choice leaves to say, the file to install or the version, the device and the linked projects. */
export function SessionDetails({ choice, version, target, linked, installFile, installer, onSettings }: {
  choice: SessionChoice; version: ReturnType<typeof useProjectOptions>; target: ReturnType<typeof useTargetDevices>;
  linked: ReturnType<typeof useLinkedProjects>; installFile: ReturnType<typeof useInstallFile>; installer?: Installer; onSettings: () => void;
}) {
  const { selection, objective, origin } = choice;
  const { options } = version;
  const fromFile = objective === 'install' && origin === 'file';
  const stageShown = options.stages.length > 1 || !selection.stage;
  const configured = !version.noConfiguration && !version.loading;
  const detailed = fromFile || version.hasRef || Boolean(version.change) || target.native || (configured && (stageShown || options.variants.length > 0)) || linked.rows.length > 0;
  if (!detailed) return null;
  return <div className="ns-section">
    <h3 className="ns-title">Detalhes</h3>
    {fromFile ? <InstallFile state={installFile} onSettings={onSettings} {...(installer ? { installer } : {})} /> : <>
      <VersionFields choice={choice} version={version} stageShown={stageShown} configured={configured} />
      {isNative(selection.platform) && <DeviceField onSettings={onSettings} platform={selection.platform} target={target} choice={choice} {...(installer ? { installer } : {})} />}
      {linked.rows.length > 0 && <LinkedProjectRows linked={linked} onReread={version.rereadRefs} />}
    </>}
  </div>;
}
