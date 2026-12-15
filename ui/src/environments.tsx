import { useCallback, useEffect, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowLeft, FileCog, FolderGit2, KeyRound, LayoutDashboard, Play, Trash2 } from 'lucide-react';
import { useFlash } from './features/busy';
import { Skeleton } from './features/skeleton';
import { ConfirmDialog } from './features/confirm';
import { ProjectRequirements, type ConfigureTarget } from './features/requirements/ProjectRequirements';
import { ProjectFacts, EnvironmentPicker } from './features/projects/ProjectSections';
import { AddProject } from './features/projects/AddProject';
import { MoreMenu } from './features/projects/more-menu';
import { ProjectConfig } from './features/projects/ProjectConfig';
import { ProjectValues } from './features/projects/ProjectValues';
import { RefPicker, type CommitInfo } from './features/new-session/ref-picker';
import { useProjectContract, useProjectVersion } from './features/projects/use-project-version';
import { declaredPlatforms, fromContract, variablesIn } from './features/projects/contract-model';
import type { RequirementsFocus } from './features/prerequisites';
import type { Installer } from './features/install-tool';
import { errorOf, messageFor } from './runner-error';
import './features/projects/projects.css';

type StageSpec = { angularConfiguration: string | null };
type Manifest = { id: string; kind?: string; displayName: string; angularProject?: string; stages: Record<string, StageSpec>; variants: string[]; platforms: Record<string, object | null> };
type Repository = { id: string; checkoutPath: string; manifest: Manifest };
type BrokenRepository = { id: string; checkoutPath: string; problem: string };
type RunningSession = { repositoryId?: string; state: string };

function useNotice() {
  const [message, updateMessage] = useState('');
  const [failed, setFailed] = useState(false);
  useFlash(failed ? '' : message, updateMessage);
  return { message, failed, setMessage: (value: string) => { setFailed(false); updateMessage(value); },
    setErrorMessage: (error: unknown) => { setFailed(true); updateMessage(messageFor(errorOf(error).code)); } };
}

type Section = 'overview' | 'config' | 'variables';
const sections = [['overview', 'Visão geral'], ['config', 'Configuração'], ['variables', 'Variáveis']] as const;
const folderName = (path: string, fallback: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? fallback;

export function Environments({ focus, installer, onNewSession, onOpenSettings, onOpenGuide }: { focus: RequirementsFocus | null; installer: Installer; onNewSession: (id: string) => void; onOpenSettings: () => void; onOpenGuide: (file: string) => void }) {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [broken, setBroken] = useState<BrokenRepository[]>([]);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [removeTarget, setRemoveTarget] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [id, setId] = useState('');
  const [chosenStage, setStage] = useState('');
  const [valueKey, setValueKey] = useState<string>();
  const [tab, setTab] = useState<Section>('overview');
  const [added, setAdded] = useState('');
  useFlash(added, setAdded);
  const { message, failed, setMessage, setErrorMessage } = useNotice();
  const selected = repositories.find(item => item.id === id);
  const version = useProjectVersion(id);
  const contract = useProjectContract(id, version.selection);
  const environments = Object.entries(contract.view?.contract?.environments ?? {}).map(([key, item]) => ({ id: key, label: item.name ?? key }));
  const stage = environments.some(item => item.id === chosenStage) ? chosenStage : environments[0]?.id ?? '';
  const findCommit = async (sha: string) => ((await window.runner.invoke('git.branches', { repositoryId: id, find: sha })) as { commit: CommitInfo | null }).commit;
  async function refresh() {
    const all = await window.runner.invoke('catalog.list', {}) as (Repository | (BrokenRepository & { manifest?: undefined }))[];
    const items = all.filter((item): item is Repository => !('problem' in item));
    setRepositories(items);
    setBroken(all.filter((item): item is BrokenRepository => 'problem' in item));
    return items;
  }
  const alive = useRef(true);
  const loadRunning = useCallback(() => {
    window.runner.invoke('session.list', {}).then(result => {
      if (alive.current && Array.isArray(result)) setRunning(new Set((result as RunningSession[]).filter(item => ['RUNNING', 'APP_READY'].includes(item.state) && item.repositoryId).map(item => item.repositoryId as string)));
    }, () => {});
  }, []);
// biome-ignore lint/correctness/useExhaustiveDependencies: a lista e as sessões são relidas ao abrir, ao voltar para a janela e quando o núcleo avisa que mudaram.
  useEffect(() => {
    alive.current = true;
    const reload = () => { void refresh().catch(() => {}); loadRunning(); };
    void refresh().catch(error => setErrorMessage(error));
    window.addEventListener('focus', reload);
    const unsubscribe = window.runner.on(message => { if (message.event === 'project.changed' || message.event === 'catalog.changed') void refresh().catch(() => {}); else if (message.event === 'session.changed') loadRunning(); });
    return () => { alive.current = false; window.removeEventListener('focus', reload); unsubscribe(); };
  }, []);
// biome-ignore lint/correctness/useExhaustiveDependencies: reconsulta as sessões quando um projeto abre ou fecha.
  useEffect(() => { if (!selected) loadRunning(); }, [Boolean(selected)]);
  function selectRepository(repositoryId: string) {
    setTab('overview'); setId(repositoryId); setStage(''); setValueKey(undefined);
  }
// biome-ignore lint/correctness/useExhaustiveDependencies: reage a um novo foco ou à chegada da lista, não a cada render.
  useEffect(() => {
    if (focus?.kind !== 'project' || !repositories.some(item => item.id === focus.repositoryId)) return;
    selectRepository(focus.repositoryId);
    if (focus.tab) configure({ tab: focus.tab, stage: focus.stage, key: focus.key });
  }, [focus, repositories.length]);
  async function registered(repositoryId: string) {
    try { await refresh(); setAdded('Projeto adicionado.'); selectRepository(repositoryId); }
    catch (error) { setErrorMessage(error); }
  }
  async function remove() {
    setConfirmRemove(false);
    const target = removeTarget || id;
    setRemoveTarget('');
    try { await window.runner.invoke('catalog.remove', { id: target }); selectRepository(''); await refresh(); setMessage('Projeto removido.'); }
    catch (error) { setErrorMessage(error); }
  }
  function configure(target: ConfigureTarget) {
    if (target.stage) setStage(target.stage);
    setValueKey(target.key); setTab(target.tab === 'values' ? 'variables' : target.tab);
  }
  const pickStage = (value: string) => { setStage(value); setValueKey(undefined); };
  const empty = repositories.length === 0 && broken.length === 0;
  return <section aria-labelledby={selected ? 'project-title' : undefined} aria-label={selected ? undefined : 'Projetos'}>
    {selected ? <>
      <div className="project-head">
        <button type="button" className="ghost" onClick={() => selectRepository('')}><ArrowLeft size={16} aria-hidden="true" />Todos os projetos</button>
        <h2 id="project-title">{selected.manifest.displayName}</h2>
        <div className="actions"><button type="button" className="primary" onClick={() => onNewSession(selected.id)}><Play size={16} aria-hidden="true" />Nova sessão</button>
          <MoreMenu>{close => <button type="button" role="menuitem" className="ghost" onClick={() => { close(); setConfirmRemove(true); }}><Trash2 size={16} aria-hidden="true" />Remover projeto</button>}</MoreMenu></div>
      </div>
      <div className="field version-field"><label htmlFor="project-version">Versão</label>
        <RefPicker id="project-version" key={selected.id} branches={version.refs?.branches ?? []} tags={version.refs?.tags ?? []} value={version.ref} onChange={version.setRef} findCommit={findCommit} /></div>
      <Tabs.Root value={tab} onValueChange={value => setTab(value as Section)}>
        <Tabs.List aria-label="Seções do projeto" className="tabs">{sections.map(([value, label]) =>
          <Tabs.Trigger key={value} value={value} id={`tab-${value}`} aria-controls={`panel-${value}`}>{(() => { const Icon = { overview: LayoutDashboard, config: FileCog, variables: KeyRound }[value]; return <Icon size={16} aria-hidden="true" />; })()}{label}</Tabs.Trigger>)}</Tabs.List>
        <Tabs.Content value="overview" forceMount id="panel-overview" aria-labelledby="tab-overview" hidden={tab !== 'overview'}>
          {contract.failure ? <p role="alert">{contract.failure}</p>
            : !contract.view ? <Skeleton label="Lendo a configuração…" />
            : !contract.view.contract ? <>
              <ProjectFacts project={selected} platforms={[]} />
              <div className="notice" data-tone="warn" role="status">{contract.view.invalid?.message ?? 'Esta branch não tem configuração.'}
                <button type="button" onClick={() => configure({ tab: 'config' })}>{contract.view.invalid ? 'Abrir configuração' : 'Criar configuração'}</button></div></>
            : <>
              <ProjectFacts project={selected} platforms={declaredPlatforms(contract.view.contract)} environments={environments} onHowTo={() => onOpenGuide('arquivo-do-projeto.md')} />
              <ProjectRequirements key={`${selected.id}/${version.ref}`} availability={contract.view.availability} selection={version.selection ?? { sourceMode: 'local' }} installer={installer} repository={fromContract(selected, contract.view.contract)} focus={focus} onConfigure={configure} onOpenSettings={onOpenSettings} onHowTo={() => onOpenGuide('arquivo-do-projeto.md')} />
            </>}
        </Tabs.Content>
        <Tabs.Content value="config" forceMount id="panel-config" aria-labelledby="tab-config" hidden={tab !== 'config'}>
          <ProjectConfig key={`${selected.id}/${version.ref}`} view={contract.view} failure={contract.failure} loading={contract.loading} selection={version.selection} onSaved={contract.reload} onHowTo={() => onOpenGuide('arquivo-do-projeto.md')} />
        </Tabs.Content>
        <Tabs.Content value="variables" id="panel-variables" aria-labelledby="tab-variables">
          {contract.failure ? <p role="alert">{contract.failure}</p>
            : !contract.view ? <Skeleton label="Lendo a configuração…" />
            : !contract.view.contract || !version.selection ? <p className="hint">Esta versão não tem o arquivo do projeto. Crie a configuração na aba Configuração.</p>
            : !contract.view.contract.variables?.length ? <p className="hint">Este projeto não declara variáveis. Para o projeto receber uma, declare o nome em variables, na aba Configuração.</p>
            : <section className="config-values" aria-label="Valores das variáveis">
              <EnvironmentPicker options={environments} stage={stage} onChange={pickStage} />
              {stage && <ProjectValues key={`${selected.id}/${stage}`} repositoryId={selected.id} selection={version.selection} variables={variablesIn(contract.view.contract, stage)} stage={stage} focusKey={valueKey} />}</section>}
        </Tabs.Content>
      </Tabs.Root>
    </> : empty
      ? <div className="empty-state"><FolderGit2 className="empty-icon" aria-hidden="true" />
          <h3>Nenhum projeto ainda</h3><p>Escolha a pasta de um projeto Git deste computador.</p><AddProject onAdded={id => { void registered(id); }} /></div>
      : <>
        <div className="list-head"><AddProject onAdded={id => { void registered(id); }} /></div>
        <ul className="rows project-list" aria-label="Projetos cadastrados">{repositories.map(repo => <li className="project-row" key={repo.id}>
          <button type="button" className="project-open" onClick={() => selectRepository(repo.id)} aria-label={`Abrir ${repo.manifest.displayName}`}>
            <span className="row-main"><strong>{repo.manifest.displayName}</strong>
              {folderName(repo.checkoutPath, repo.id) !== repo.manifest.displayName && <span>{folderName(repo.checkoutPath, repo.id)}</span>}</span>
            {running.has(repo.id) && <span className="state" data-state="ok">Em execução</span>}
          </button>
          <button type="button" className="ghost icon-only" aria-label={`Remover ${repo.manifest.displayName}`} onClick={() => { setRemoveTarget(repo.id); setConfirmRemove(true); }}><Trash2 size={16} aria-hidden="true" /></button>
        </li>)}{broken.map(item => { const name = folderName(item.checkoutPath, item.id); return <li className="project-row is-broken" key={item.id}>
          <span className="row-main"><strong>{name}</strong><span>{messageFor(item.problem)}</span></span>
          <span className="actions"><AddProject compact label="Escolher a nova pasta" replaces={item.id} onAdded={id => { void registered(id); }} />
            <button type="button" className="ghost icon-only" onClick={() => { setRemoveTarget(item.id); setConfirmRemove(true); }} aria-label={`Remover ${name}`}><Trash2 size={16} aria-hidden="true" /></button></span>
        </li>; })}</ul>
      </>}
    <ConfirmDialog open={confirmRemove} title="Remover este projeto?" confirmLabel="Remover projeto" onCancel={() => { setConfirmRemove(false); setRemoveTarget(''); }} onConfirm={() => { void remove(); }}>
      <p>{removeTarget ? (repositories.find(item => item.id === removeTarget)?.manifest.displayName ?? 'Este cadastro') : selected?.manifest.displayName} sai da lista do Runner. A pasta e o código no seu computador não são apagados.</p>
    </ConfirmDialog>
    {added && <p role="status">{added}</p>}
    {message && <p aria-live="polite" className="notice" data-tone={failed ? undefined : /^Nenhum/.test(message) ? 'warn' : 'ok'} role={failed ? 'alert' : 'status'}>{message}</p>}
  </section>;
}
