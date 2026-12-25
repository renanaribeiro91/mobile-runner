import { FolderGit2 } from 'lucide-react';
import { kindLabels } from '../../../../../src/contexts/projects/domain/version-label.mjs';
import type { Installer } from '../../requirements/components/install-tool';
import { LongText } from '../../../shared/components/long-text';
import type { RequirementsFocus } from '../../requirements/components/prerequisites';
import { AddProject } from '../../projects/components/AddProject';
import { SessionFacts } from '../../sessions/workspace/components/SessionFacts';
import { Skeleton } from '../../../shared/components/skeleton';
import { DeviceField } from '../devices/components/DeviceField';
import { InstallFile, useInstallFile } from '../install/components/install-file';
import { InstallResult } from '../install/components/install-result';
import { LinkedProjectRows } from './LinkedProjectRows';
import { ObjectiveCards } from './ObjectiveCards';
import { PlanResults } from './PlanResults';
import { ProjectChoice } from './ProjectChoice';
import { Segmented } from './Segmented';
import { intentOf, isNative } from '../model/session-choice';
import type { Origin } from '../model/session-choice.types';
import { StartButton, type StartState } from './StartButton';
import { startSentence } from '../model/start-sentence';
import { useMatchingInstall, useMatchingSession } from '../hooks/use-in-progress';
import { useLinkedProjects } from '../hooks/use-linked-projects';
import { useProjectOptions } from '../hooks/use-project-options';
import { useRegisteredProjects } from '../hooks/use-registered-projects';
import { useSessionChoice } from '../hooks/use-session-choice';
import { useSessionStart } from '../hooks/use-session-start';
import { useTargetDevices } from '../devices/hooks/use-target-devices';
import { VersionFields } from './VersionFields';
import '../styles/new-session.css';

type Props = {
  installer?: Installer; active?: boolean; choose?: { id: string; request: number }; onStarted?: () => void; onOpen?: (id: string) => void;
  onPrerequisites?: (version?: string) => void; onRequirements?: (focus: RequirementsFocus) => void; onOpenGuide?: (file: string) => void;
};

export function NewSession({ active = true, choose, onStarted, onOpen, onPrerequisites, onRequirements, onOpenGuide, installer }: Props = {}) {
  const choice = useSessionChoice();
  const { selection, preflight, objective, origin } = choice;
  const projects = useRegisteredProjects({ active, choice, wanted: choose });
  const { repositories } = projects;
  const version = useProjectOptions({ active, choice, registered: repositories.find(repo => repo.id === selection.repositoryId) });
  const { selected, options } = version;
  const installing = objective === 'install', fromFile = installing && origin === 'file';
  const installFile = useInstallFile(selection.platform === 'ios' ? 'ios' : 'android', next => choice.changeField('platform', next));
  const linked = useLinkedProjects({ active, choice, allowed: Boolean(selection.repositoryId) && !installing, refsTick: version.refsTick });
  const target = useTargetDevices({ active, selection });
  const { native, androidUser } = target;

  const checking = preflight.status === 'CHECKING';
  const canCheck = !version.loading && !version.noConfiguration && !!selected && !!selection.stage && !!selection.platform && version.validRef && !projects.loading && !projects.failure && !checking;
  const request = intentOf(selection, { androidUser, links: linked.active });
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

  const used = fromFile ? installFile.devices?.find(device => device.id === installFile.device) : target.used;
  const deviceLine = !native ? '' : fromFile || selection.device ? used?.name ?? '' : used ? `${used.name} (automático)` : 'Automático';
  const stageShown = options.stages.length > 1 || !selection.stage;
  const configured = !version.noConfiguration && !version.loading;
  const detailed = fromFile || version.hasRef || Boolean(version.change) || native || (configured && (stageShown || options.variants.length > 0)) || linked.rows.length > 0;
  const code = fromFile ? '' : objective === 'dev' ? version.refs?.current?.name ?? '' : selection.ref.trim();

  const nothingYet = repositories.length === 0;
  if (nothingYet && projects.loading) return <section aria-label="Nova sessão" className="new-session"><Skeleton label="Carregando seus projetos…" rows={8} /></section>;
  if (nothingYet && !projects.failure) return <section aria-label="Nova sessão" className="new-session"><div className="empty-state"><FolderGit2 className="empty-icon" aria-hidden="true" />
    <h3>Nenhum projeto ainda</h3>
    <p>Escolha a pasta de um projeto Git deste computador.</p>
    <AddProject onAdded={id => { void projects.refresh(id); }} /></div></section>;
  return <section aria-label="Nova sessão" className="new-session">
    {projects.failure && <p role="alert">{projects.failure}</p>}
    <div className="ns-layout">
      <div className="ns-form">
        <ProjectChoice projects={projects} choice={choice} version={version} onRequirements={onRequirements} onOpenGuide={onOpenGuide} />
        {selected && <div className="ns-section">
          <h3 className="ns-title" id="new-session-objective">O que você quer fazer</h3>
          <ObjectiveCards value={objective} onChange={choice.chooseObjective} installDisabled={!native} />
          {installing && <Segmented name="new-session-origin" label="Origem" value={origin} onChange={value => choice.setOrigin(value as Origin)}
            options={[{ value: 'branch', label: 'De uma branch' }, { value: 'file', label: 'De um arquivo' }]} />}
        </div>}
        {selected && detailed && <div className="ns-section">
          <h3 className="ns-title">Detalhes</h3>
          {fromFile ? <InstallFile state={installFile} {...(installer ? { installer } : {})} /> : <>
            <VersionFields choice={choice} version={version} stageShown={stageShown} configured={configured} />
            {isNative(selection.platform) && <DeviceField platform={selection.platform} target={target} choice={choice} {...(installer ? { installer } : {})} />}
            {linked.rows.length > 0 && <LinkedProjectRows linked={linked} onReread={version.rereadRefs} />}
          </>}
        </div>}
      </div>
      <div className="ns-side">
        <aside className="ns-summary" aria-label="Resumo">
          <h3 className="ns-title">Resumo</h3>
          {selected && <SessionFacts row={{ id: '', state: '', kind: kindLabels[objective], label: selected.manifest.displayName, version: fromFile || !preflight.appVersion ? '' : `v${preflight.appVersion}`,
            code, stage: selection.stage ? version.stageName(selection.stage) : '', variant: options.variants.length > 0 ? version.variantName(selection.variant) : '',
            platform: selection.platform, device: deviceLine, status: ['', undefined], ended: false, relation: '' }} testIds={false} />}
          <p className="ns-sentence" aria-live="polite" aria-atomic="true" data-testid="summary-text">
            {startSentence({ chosen: Boolean(selected), objective, native, fromFile, noDevices: target.none, device: used?.name, ref: selection.ref.trim(), linked: linked.active.length })}</p>
          <div className="start-bar">
            <StartButton state={state} busy={run.starting || checking || installRunning} disabled={!selected || refused} onPress={press} />
            {objective === 'branch' && native && !target.none && <small className="hint" data-testid="start-effect">Substitui o app que já estiver no aparelho.</small>}
          </div>
        </aside>
        <div className="ns-status">
          {installing && install.shown && <InstallResult operation={install.shown} app={fromFile ? installFile.appName : selected?.manifest.displayName ?? 'O app'} waiting={install.waitingBehind} onOpen={onOpen} />}
          <PlanResults preflight={preflight} {...(installer ? { installer } : {})} onFixed={() => void run.check()} onSettings={() => onPrerequisites?.()}
            onStartProject={id => choice.changeProject(repositories.find(repo => repo.id === id))} />
          {run.message && <p role="alert"><LongText text={run.message} /></p>}
        </div>
      </div>
    </div>
  </section>;
}
