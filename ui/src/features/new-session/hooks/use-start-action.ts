import { intentOf } from '../model/session-choice';
import type { StartState } from '../model/start-button.types';
import type { useInstallFile } from '../install/hooks/use-install-file';
import type { useTargetDevices } from '../devices/hooks/use-target-devices';
import { useMatchingInstall, useMatchingSession } from './use-in-progress';
import type { useLinkedProjects } from './use-linked-projects';
import type { useProjectOptions } from './use-project-options';
import type { useRegisteredProjects } from './use-registered-projects';
import type { SessionChoice } from './use-session-choice';
import { useSessionStart } from './use-session-start';

type Deps = {
  active: boolean; choice: SessionChoice; projects: ReturnType<typeof useRegisteredProjects>; version: ReturnType<typeof useProjectOptions>;
  linked: ReturnType<typeof useLinkedProjects>; target: ReturnType<typeof useTargetDevices>; installFile: ReturnType<typeof useInstallFile>;
  onOpen?: (id: string) => void; onStarted?: () => void;
};

/** What the one button of the summary does with the choice: verify and start, install, or open what is already in progress. */
export function useStartAction({ active, choice, projects, version, linked, target, installFile, onOpen, onStarted }: Deps) {
  const { selection, preflight, objective, origin } = choice;
  const { selected } = version;
  const installing = objective === 'install', fromFile = installing && origin === 'file';
  const checking = preflight.status === 'CHECKING';
  const canCheck = !version.loading && !version.noConfiguration && !!selected && !!selection.stage && !!selection.platform && version.validRef && !projects.loading && !projects.failure && !checking;
  const request = intentOf(selection, { androidUser: target.androidUser, links: linked.active });
  const run = useSessionStart({ choice, allowed: canCheck, request, install: installing, onOpen, onStarted });
  const noTarget = installing && !fromFile && !target.devices?.length;
  const install = useMatchingInstall(!installing ? null : !fromFile ? canCheck && !noTarget ? { intent: request } : null
    : installFile.file && installFile.device && !installFile.problem ? { path: installFile.file, device: installFile.device } : null, active);
  const runningSession = useMatchingSession(!installing && canCheck && selected ? request : null, active, run.starting);

  const installRunning = installing && install.running !== null;
  const opensRunning = runningSession !== '';
  const state: StartState = run.starting ? 'starting' : checking && !opensRunning ? 'checking' : installRunning ? 'installing'
    : installing ? install.last ? 'install-again' : 'install' : opensRunning ? 'open' : 'start';
  const refused = installRunning || (opensRunning ? false : fromFile ? !installFile.ready : !canCheck || run.starting || (installing ? noTarget : linked.blocked));
  function press() {
    if (opensRunning) onOpen?.(runningSession);
    else if (fromFile) void installFile.install().then(id => { if (id) onOpen?.(id); });
    else if (installing) void run.installBranch();
    else { choice.pressed.current = true; void run.check(); }
  }
  return { state, refused, busy: run.starting || checking || installRunning, press, install, run };
}
export type StartAction = ReturnType<typeof useStartAction>;
