import { intentOf } from '../../choice/model/session-choice';
import { useVersionNotices } from '../../plan/hooks/use-version-notices';
import type { StartState } from '../types/start-button.types';
import { useMatchingInstall } from './use-matching-install';
import { useMatchingSession } from './use-matching-session';
import { useSessionStart } from './use-session-start';
import type { Deps } from '../types/use-start-action.types';

/** What the one button of the summary does with the choice: verify and start, install, or open what is already in progress. */
export function useStartAction({ active, choice, projects, version, linked, target, installFile, onOpen, onStarted }: Deps) {
  const { selection, preflight, objective, origin } = choice;
  const { selected } = version;
  const installing = objective === 'install', fromFile = installing && origin === 'file';
  const checking = preflight.status === 'CHECKING';
  const canCheck = !version.loading && !version.noConfiguration && !!selected && !!selection.stage && !!selection.platform && version.validRef && !projects.loading && !projects.failure && !checking && !target.settling;
  const request = intentOf(selection, { androidUser: target.androidUser, links: linked.active });
  const run = useSessionStart({ choice, allowed: canCheck, request, install: installing, onOpen, onStarted });
  const noTarget = installing && !fromFile && !target.devices?.length;
  const install = useMatchingInstall(!installing ? null : !fromFile ? canCheck && !noTarget ? { intent: request } : null
    : installFile.file && installFile.device && !installFile.problem ? { path: installFile.file, device: installFile.device } : null, active);
  const runningSession = useMatchingSession(!installing && canCheck && selected ? request : null, active, run.starting);

  // Only an app built here can differ in version from its device; what is already open has nothing left to say.
  const notices = useVersionNotices(active && canCheck && !installing && selection.platform !== 'web' && !runningSession && !run.starting ? request : null);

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
  return { state, refused, busy: run.starting || checking || installRunning, press, install, run, notices };
}
export type StartAction = ReturnType<typeof useStartAction>;
