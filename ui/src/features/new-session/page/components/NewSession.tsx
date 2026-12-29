import { FolderGit2 } from 'lucide-react';
import { LongText } from '../../../../shared/text/components/LongText';
import { AddProject } from '../../../projects/add/components/AddProject';
import { Skeleton } from '../../../../shared/feedback/components/Skeleton';
import { useInstallFile } from '../../install/hooks/use-install-file';
import { InstallResult } from '../../install/components/InstallResult';
import { ObjectiveCards } from '../../objective/components/ObjectiveCards';
import { PlanResults } from '../../plan/components/PlanResults';
import { ProjectChoice } from '../../project/components/ProjectChoice';
import { Segmented } from '../../choice/components/Segmented';
import { SessionDetails } from '../../choice/components/SessionDetails';
import { SessionSummary } from '../../start/components/SessionSummary';
import { useStartAction } from '../../start/hooks/use-start-action';
import type { Origin } from '../../choice/types/session-choice.types';
import { useLinkedProjects } from '../../linked/hooks/use-linked-projects';
import { useProjectOptions } from '../../project/hooks/use-project-options';
import { useRegisteredProjects } from '../../project/hooks/use-registered-projects';
import { useSessionChoice } from '../../choice/hooks/use-session-choice';
import { useTargetDevices } from '../../devices/hooks/use-target-devices';
import '../styles/new-session.css';
import type { Props } from '../types/new-session.types';

export function NewSession({ active = true, choose, onStarted, onOpen, onPrerequisites, onRequirements, onOpenGuide, installer }: Props = {}) {
  const choice = useSessionChoice();
  const { selection, preflight, objective, origin } = choice;
  const projects = useRegisteredProjects({ active, choice, wanted: choose });
  const { repositories } = projects;
  const version = useProjectOptions({ active, choice, registered: repositories.find(repo => repo.id === selection.repositoryId) });
  const { selected } = version;
  const installing = objective === 'install', fromFile = installing && origin === 'file';
  const installFile = useInstallFile(selection.platform === 'ios' ? 'ios' : 'android', next => choice.changeField('platform', next));
  const linked = useLinkedProjects({ active, choice, allowed: Boolean(selection.repositoryId) && !installing, refsTick: version.refsTick });
  const target = useTargetDevices({ active, choice });
  const action = useStartAction({ active, choice, projects, version, linked, target, installFile, onOpen, onStarted });
  const { install, run, notices } = action;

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
          <ObjectiveCards value={objective} onChange={choice.chooseObjective} installDisabled={!target.native} />
          {installing && <Segmented name="new-session-origin" label="Origem" value={origin} onChange={value => choice.setOrigin(value as Origin)}
            options={[{ value: 'branch', label: 'De uma branch' }, { value: 'file', label: 'De um arquivo' }]} />}
        </div>}
        {selected && <SessionDetails choice={choice} version={version} target={target} linked={linked} installFile={installFile} onSettings={() => onPrerequisites?.()} {...(installer ? { installer } : {})} />}
      </div>
      <div className="ns-side">
        <SessionSummary choice={choice} version={version} target={target} installFile={installFile} linked={linked} action={action} />
        <div className="ns-status">
          {installing && install.shown && <InstallResult operation={install.shown} app={fromFile ? installFile.appName : selected?.manifest.displayName ?? 'O app'} waiting={install.waitingBehind} onOpen={onOpen} />}
          <PlanResults preflight={preflight} notices={notices} {...(installer ? { installer } : {})} onFixed={() => void run.check()} onSettings={() => onPrerequisites?.()}
            onStartProject={id => choice.changeProject(repositories.find(repo => repo.id === id))} />
          {run.message && <p role="alert"><LongText text={run.message} /></p>}
        </div>
      </div>
    </div>
  </section>;
}
