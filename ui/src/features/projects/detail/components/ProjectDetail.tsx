import * as Tabs from '@radix-ui/react-tabs';
import { Skeleton } from '../../../../shared/feedback/components/Skeleton';
import { RefPicker } from '../../../new-session/version/components/RefPicker';
import { findCommit } from '../../../new-session/version/model/git-refs';
import { ProjectConfig } from '../../configuration/components/ProjectConfig';
import { sections } from '../constants/project-sections.constants';
import { useProjectContract } from '../hooks/use-project-contract';
import { useProjectSection } from '../hooks/use-project-section';
import { useProjectVersion } from '../hooks/use-project-version';
import type { Props, Section } from '../types/project-detail.types';
import { ProjectHead } from './ProjectHead';
import { ProjectOverview } from './ProjectOverview';
import { ProjectVariables } from './ProjectVariables';

/** One project: the version being looked at, what it runs, its configuration file and the values of its variables. */
export function ProjectDetail({ selected, focus, installer, onBack, onRemove, onNewSession, onOpenSettings, onOpenGuide }: Props) {
  const { id } = selected;
  const { section, stage: chosenStage, key: valueKey, configure, show, pickStage } = useProjectSection(id, focus);
  const { refs, ref, selection, setRef } = useProjectVersion(id);
  const { view, failure, loading, reload } = useProjectContract(id, selection);
  const environments = Object.entries(view?.contract?.environments ?? {}).map(([key, item]) => ({ id: key, label: item.name ?? key }));
  const stage = environments.some(item => item.id === chosenStage) ? chosenStage : environments[0]?.id ?? '';
  const howTo = () => onOpenGuide('arquivo-do-projeto.md');
  const reading = failure ? <p role="alert">{failure}</p> : <Skeleton label="Lendo a configuração…" />;
  return <>
    <ProjectHead name={selected.manifest.displayName} onBack={onBack} onNewSession={() => onNewSession(id)} onRemove={onRemove} />
    <div className="field version-field"><label htmlFor="project-version">Versão</label>
      <RefPicker id="project-version" key={id} branches={refs?.branches ?? []} tags={refs?.tags ?? []} value={ref} onChange={setRef} findCommit={sha => findCommit(id, sha)} /></div>
    <Tabs.Root value={section} onValueChange={value => show(value as Section)}>
      <Tabs.List aria-label="Seções do projeto" className="tabs">{sections.map(([value, label, Icon]) =>
        <Tabs.Trigger key={value} value={value} id={`tab-${value}`} aria-controls={`panel-${value}`}><Icon size={16} aria-hidden="true" />{label}</Tabs.Trigger>)}</Tabs.List>
      <Tabs.Content value="overview" forceMount id="panel-overview" aria-labelledby="tab-overview" hidden={section !== 'overview'}>
        {view && !failure ? <ProjectOverview key={`${id}/${ref}`} selected={selected} view={view} selection={selection} environments={environments} installer={installer} focus={focus} onConfigure={configure} onOpenSettings={onOpenSettings} onHowTo={howTo} /> : reading}
      </Tabs.Content>
      <Tabs.Content value="config" forceMount id="panel-config" aria-labelledby="tab-config" hidden={section !== 'config'}>
        <ProjectConfig key={`${id}/${ref}`} view={view} failure={failure} loading={loading} selection={selection} onSaved={reload} onHowTo={howTo} />
      </Tabs.Content>
      <Tabs.Content value="variables" id="panel-variables" aria-labelledby="tab-variables">
        {view && !failure ? <ProjectVariables repositoryId={id} contract={view.contract} selection={selection} environments={environments} stage={stage} focusKey={valueKey} onStage={pickStage} /> : reading}
      </Tabs.Content>
    </Tabs.Root>
  </>;
}
