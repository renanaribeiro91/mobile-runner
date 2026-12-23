import { useEffect, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowLeft, FileCog, KeyRound, LayoutDashboard, Play, Route, Trash2 } from 'lucide-react';
import type { Installer } from '../install-tool';
import { findCommit } from '../new-session/git-refs';
import { RefPicker } from '../new-session/ref-picker';
import type { RequirementsFocus } from '../prerequisites';
import { ProjectRequirements, type ConfigureTarget } from '../requirements/ProjectRequirements';
import { Skeleton } from '../skeleton';
import { declaredPlatforms, fromContract, variablesIn } from './contract-model';
import { KnownScreens } from './KnownScreens';
import { MoreMenu } from './more-menu';
import { ProjectConfig } from './ProjectConfig';
import { EnvironmentPicker, ProjectFacts } from './ProjectSections';
import { ProjectValues } from './ProjectValues';
import type { Repository } from './repository.types';
import { useProjectContract, useProjectVersion } from './use-project-version';

type Section = 'overview' | 'config' | 'variables' | 'screens';
const sections = [['overview', 'Visão geral', LayoutDashboard], ['config', 'Configuração', FileCog], ['variables', 'Variáveis', KeyRound], ['screens', 'Telas conhecidas', Route]] as const;

type Props = {
  selected: Repository; focus: RequirementsFocus | null; installer: Installer;
  onBack: () => void; onRemove: () => void; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void;
};

/** One project: the version being looked at, what it runs, its configuration file and the values of its variables. */
export function ProjectDetail({ selected, focus, installer, onBack, onRemove, onNewSession, onOpenSettings, onOpenGuide }: Props) {
  const { id } = selected;
  const [chosenStage, setStage] = useState('');
  const [valueKey, setValueKey] = useState<string>();
  const [tab, setTab] = useState<Section>('overview');
  const version = useProjectVersion(id);
  const contract = useProjectContract(id, version.selection);
  const environments = Object.entries(contract.view?.contract?.environments ?? {}).map(([key, item]) => ({ id: key, label: item.name ?? key }));
  const stage = environments.some(item => item.id === chosenStage) ? chosenStage : environments[0]?.id ?? '';
  const howTo = () => onOpenGuide('arquivo-do-projeto.md');
  function configure(target: ConfigureTarget) {
    if (target.stage) setStage(target.stage);
    setValueKey(target.key); setTab(target.tab === 'values' ? 'variables' : target.tab);
  }
  const pickStage = (value: string) => { setStage(value); setValueKey(undefined); };
  // Another screen asked for one of this project's items.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage a um novo pedido, não a cada render.
  useEffect(() => {
    if (focus?.kind === 'project' && focus.repositoryId === id && focus.tab) configure({ tab: focus.tab, stage: focus.stage, key: focus.key });
  }, [focus]);
  const overview = () => contract.failure ? <p role="alert">{contract.failure}</p>
      : !contract.view ? <Skeleton label="Lendo a configuração…" />
      : !contract.view.contract ? <>
        <ProjectFacts project={selected} platforms={[]} />
        <div className="notice" data-tone="warn" role="status">{contract.view.invalid?.message ?? 'Esta branch não tem configuração.'}
          <button type="button" onClick={() => configure({ tab: 'config' })}>{contract.view.invalid ? 'Abrir configuração' : 'Criar configuração'}</button></div></>
      : <>
        <ProjectFacts project={selected} platforms={declaredPlatforms(contract.view.contract)} environments={environments} onHowTo={howTo} />
        <ProjectRequirements key={`${selected.id}/${version.ref}`} availability={contract.view.availability} selection={version.selection ?? { sourceMode: 'local' }} installer={installer} repository={fromContract(selected, contract.view.contract)} focus={focus} onConfigure={configure} onOpenSettings={onOpenSettings} onHowTo={howTo} />
      </>;
  const variables = () => contract.failure ? <p role="alert">{contract.failure}</p>
      : !contract.view ? <Skeleton label="Lendo a configuração…" />
      : !contract.view.contract || !version.selection ? <p className="hint">Esta versão não tem o arquivo do projeto. Crie a configuração na aba Configuração.</p>
      : !contract.view.contract.variables?.length ? <p className="hint">Este projeto não declara variáveis. Para o projeto receber uma, declare o nome em variables, na aba Configuração.</p>
      : <section className="config-values" aria-label="Valores das variáveis">
        <EnvironmentPicker options={environments} stage={stage} onChange={pickStage} />
        {stage && <ProjectValues key={`${selected.id}/${stage}`} repositoryId={selected.id} selection={version.selection} variables={variablesIn(contract.view.contract, stage)} stage={stage} focusKey={valueKey} />}</section>;
  return <>
    <div className="project-head">
      <button type="button" className="ghost" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Todos os projetos</button>
      <h2 id="project-title">{selected.manifest.displayName}</h2>
      <div className="actions"><button type="button" className="primary" onClick={() => onNewSession(selected.id)}><Play size={16} aria-hidden="true" />Nova sessão</button>
        <MoreMenu>{close => <button type="button" role="menuitem" className="ghost" onClick={() => { close(); onRemove(); }}><Trash2 size={16} aria-hidden="true" />Remover projeto</button>}</MoreMenu></div>
    </div>
    <div className="field version-field"><label htmlFor="project-version">Versão</label>
      <RefPicker id="project-version" key={selected.id} branches={version.refs?.branches ?? []} tags={version.refs?.tags ?? []} value={version.ref} onChange={version.setRef} findCommit={sha => findCommit(id, sha)} /></div>
    <Tabs.Root value={tab} onValueChange={value => setTab(value as Section)}>
      <Tabs.List aria-label="Seções do projeto" className="tabs">{sections.map(([value, label, Icon]) =>
        <Tabs.Trigger key={value} value={value} id={`tab-${value}`} aria-controls={`panel-${value}`}><Icon size={16} aria-hidden="true" />{label}</Tabs.Trigger>)}</Tabs.List>
      <Tabs.Content value="overview" forceMount id="panel-overview" aria-labelledby="tab-overview" hidden={tab !== 'overview'}>
        {overview()}
      </Tabs.Content>
      <Tabs.Content value="config" forceMount id="panel-config" aria-labelledby="tab-config" hidden={tab !== 'config'}>
        <ProjectConfig key={`${selected.id}/${version.ref}`} view={contract.view} failure={contract.failure} loading={contract.loading} selection={version.selection} onSaved={contract.reload} onHowTo={howTo} />
      </Tabs.Content>
      <Tabs.Content value="variables" id="panel-variables" aria-labelledby="tab-variables">
        {variables()}
      </Tabs.Content>
      <Tabs.Content value="screens" id="panel-screens" aria-labelledby="tab-screens">
        <KnownScreens key={id} repositoryId={id} onHowTo={() => onOpenGuide('telas-conhecidas.md')} />
      </Tabs.Content>
    </Tabs.Root>
  </>;
}
