import { ProjectRequirements } from '../../../requirements/project/components/ProjectRequirements';
import type { ConfigureTarget } from '../../../requirements/project/types/project-requirements.types';
import { declaredPlatforms, fromContract } from '../../configuration/model/contract-model';
import type { ContractView } from '../../configuration/types/contract-model.types';
import type { Environment, Props } from '../types/project-detail.types';
import type { Selection } from '../types/use-project-version.types';
import { ProjectFacts } from './ProjectFacts';

/** What the version runs and what is still missing for it, or how to give it a configuration. */
export function ProjectOverview({ selected, view, selection, environments, installer, focus, onConfigure, onOpenSettings, onHowTo }: Pick<Props, 'selected' | 'installer' | 'focus' | 'onOpenSettings'>
  & { view: ContractView; selection: Selection | null; environments: Environment[]; onConfigure: (target: ConfigureTarget) => void; onHowTo: () => void }) {
  if (!view.contract) return <>
    <ProjectFacts project={selected} platforms={[]} />
    <div className="notice" data-tone="warn" role="status">{view.invalid?.message ?? 'Esta branch não tem configuração.'}
      <button type="button" onClick={() => onConfigure({ tab: 'config' })}>{view.invalid ? 'Abrir configuração' : 'Criar configuração'}</button></div></>;
  return <>
    <ProjectFacts project={selected} platforms={declaredPlatforms(view.contract)} environments={environments} onHowTo={onHowTo} />
    <ProjectRequirements availability={view.availability} selection={selection ?? { sourceMode: 'local' }} installer={installer} repository={fromContract(selected, view.contract)} focus={focus} onConfigure={onConfigure} onOpenSettings={onOpenSettings} onHowTo={onHowTo} />
  </>;
}
