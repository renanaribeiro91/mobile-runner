import { hostIsMac, platformLabels, platformsForHost } from '../platform-labels';
import { InstallTool, targetFor, type InstallTarget, type Installer } from '../install-tool';
import { Skeleton } from '../skeleton';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppWindow, Code, Download, ExternalLink, FolderGit2, GitBranch, LoaderCircle, Play } from 'lucide-react';
import { iconSize, platformIcons } from '../icons';
import { defaultStage, firstRunnable, orderedStages, stageLabel } from '../stages';
import { LongText } from '../long-text';
import { CheckRow } from '../check-row';
import { checkTitles, planCodes, useCatalog, type PrerequisiteLink, type RequirementsFocus } from '../prerequisites';
import { errorOf, messageFor, explain } from '../../runner-error';
import { Hint } from '../hint';
import { lastChoice, recall, remember, type Memory } from '../last-choice';
import { PlanAction, planActionsOf } from '../plan-action';
import { AddProject } from '../projects/AddProject';
import { RefPicker, since, type CommitInfo, type RefInfo } from './ref-picker';
import { CreateDevice, DeleteDevice } from './virtual-devices';
import { InstallFile, deviceLabel, deviceNote, deviceUsable, useInstallFile, type DeviceState } from './install-file';
import { askInstall, isActive, metBy, startInstall, useInstalls, type InstallAsk } from '../installs';
import { watchDevices } from '../device-watch';
import { InstallResult } from './install-result';
import { SessionFacts } from '../sessions/SessionFacts';
import { kindLabels } from '../../../../src/contexts/projects/domain/version-label.mjs';
import './new-session.css';

type SourceMode = 'local' | 'ref';
type Objective = 'dev' | 'branch' | 'install';
type Origin = 'branch' | 'file';
type Availability = Record<string, Record<string, Record<string, { available: boolean; reason?: string }>>>;
type ContractOptions = { names: { environments: Record<string, string>; variants: Record<string, string> }; availability: Availability; requires?: unknown[] };
type Manifest = {
  displayName: string;
  defaultBranch?: string;
  stages: Record<string, unknown>;
  platforms: Record<string, object | null>;
  variants: string[];
  kind?: string;
};
type Repository = { id: string; defaultBranch?: string; manifest: Manifest };
type Link = { repositoryId: string; sourceMode: 'local' | 'ref'; ref?: string };
type Selection = {
  repositoryId: string;
  stage: string;
  platform: string;
  variant: string;
  sourceMode: SourceMode;
  ref: string;
  device: string;
  androidUser: string;
  links: Link[];
};
type LinkProvider = { repositoryId: string; name: string; label: string; startable: boolean; current: { branch: string | null; changes: number };
  running: { id: string; version: { sourceMode: 'local' | 'ref'; ref?: string }; branch?: string; port?: number; since?: string; users?: string[] }[] };
type LinkRow = { name: string; variable: string; providers: LinkProvider[] };
type Preflight = {
  status: 'DRAFT' | 'CHECKING' | 'READY' | 'BLOCKED' | 'INCOMPLETE' | 'ERROR';
  items: unknown[];
  planDigest: string | null;
  commitSha?: string;
  appVersion?: string;
  message?: string;
};
type State = { selection: Selection; preflight: Preflight };
type Action =
  | { type: 'repository'; repository?: Repository; memory?: Memory }
  | { type: 'catalog'; repositories: Repository[]; memory: Memory }
  | { type: 'options'; repository: Repository }
  | { type: 'field'; field: Exclude<keyof Selection, 'links'>; value: string }
  | { type: 'links'; value: Link[] }
  | { type: 'checking' }
  | { type: 'report'; report: Preflight }
  | { type: 'error'; message?: string };

const blankSelection: Selection = {
  repositoryId: '', stage: '', platform: '', variant: '', sourceMode: 'local', ref: '', device: '', androidUser: '', links: [],
};
type Device = { id: string; name: string; state: DeviceState; physical?: boolean; created?: boolean; connection?: 'usb' | 'wifi'; profiles?: { id: number; kind: 'work' | 'personal'; label: string; running: boolean }[] };
const draft: Preflight = { status: 'DRAFT', items: [], planDigest: '' };
const refPattern = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,179}$/;
const codePattern = /^[A-Z][A-Z0-9_]{2,100}$/;

type GitRefs = { current: (RefInfo & { dirty: boolean }) | null; changes?: number; branches: RefInfo[]; tags: RefInfo[] };
const linkTo = (repositoryId: string, ref: string): Link => ref ? { repositoryId, sourceMode: 'ref', ref } : { repositoryId, sourceMode: 'local' };
const sameRef = (item: LinkProvider['running'][number], ref: string) => ref ? item.version.sourceMode === 'ref' && item.version.ref === ref : item.version.sourceMode === 'local';
const runsIn = (provider: LinkProvider, ref: string) => provider.running.some(item => sameRef(item, ref));
const linkKey = (repositoryId: string, ref: string) => JSON.stringify([repositoryId, ref]);
/** Why a chosen branch cannot serve its row, or '' when it can or is still unknown: an unknown answer never blocks, the plan decides then. */
const linkMismatch = (offer: string | null | undefined, row: LinkRow, label: string) =>
  offer === undefined || offer === row.name ? '' : offer === null ? 'Esta versão não tem a configuração do Runner.' : `Esta versão não oferece ${label}.`;
const sinceText = (since?: string) => {
  const date = since ? new Date(since) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `desde ${date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${time}`}`;
};
const runningFact = (item: LinkProvider['running'][number]) => [item.version.sourceMode === 'ref' ? item.version.ref : item.branch ? `${item.branch} · local` : 'pasta local', item.port ? `porta ${item.port}` : '', sinceText(item.since)].filter(Boolean).join(' · ');
const folderText = (provider: LinkProvider) => [provider.current.branch, 'local'].filter(Boolean).join(' · ') + (provider.current.changes ? ` · ${provider.current.changes === 1 ? '1 alteração' : `${provider.current.changes} alterações`}` : '');
function optionsFor(repository: Repository) {
  return {
    stages: orderedStages(repository.manifest.stages),
    platforms: Object.entries(repository.manifest.platforms ?? {})
      .filter(([, config]) => config != null).map(([name]) => name),
    variants: repository.manifest.variants ?? [],
  };
}

function selectDefaults(repository?: Repository, memory: Memory = {}): Selection {
  if (!repository) return { ...blankSelection };
  const { stages, platforms, variants } = optionsFor(repository);
  const last = memory.projects?.[repository.id];
  return {
    repositoryId: repository.id,
    stage: last?.stage && stages.includes(last.stage) ? last.stage : defaultStage(repository.manifest.stages),
    platform: last?.platform && platforms.includes(last.platform) ? last.platform : platforms.includes('web') ? 'web' : platforms[0] ?? '',
    variant: variants[0] ?? '',
    sourceMode: 'local',
    ref: repository.defaultBranch || repository.manifest.defaultBranch || '',
    device: '',
    androidUser: '',
    links: [],
  };
}

function reducer(state: State, action: Action): State {
  if (action.type === 'repository') return { selection: selectDefaults(action.repository, action.memory), preflight: draft };
  if (action.type === 'catalog') {
    const repository = action.repositories.find(item => item.id === state.selection.repositoryId);
    if (!repository) {
      const initial = action.repositories.length === 1 ? action.repositories[0] : action.repositories.find(item => item.id === action.memory.project);
      return { selection: selectDefaults(initial, action.memory), preflight: draft };
    }
    const options = optionsFor(repository);
    const previous = state.selection;
    return {
      selection: {
        ...previous,
        stage: options.stages.includes(previous.stage) ? previous.stage : defaultStage(repository.manifest.stages),
        platform: options.platforms.includes(previous.platform) ? previous.platform : options.platforms[0] ?? '',
        variant: options.variants.includes(previous.variant) ? previous.variant : options.variants[0] ?? '',
      },
      preflight: draft,
    };
  }
  if (action.type === 'options') {
    const options = optionsFor(action.repository), previous = state.selection;
    const stage = options.stages.includes(previous.stage) ? previous.stage : defaultStage(action.repository.manifest.stages);
    const platform = options.platforms.includes(previous.platform) ? previous.platform : options.platforms.includes('web') ? 'web' : options.platforms[0] ?? '';
    const variant = options.variants.includes(previous.variant) ? previous.variant : options.variants[0] ?? '';
    return stage === previous.stage && platform === previous.platform && variant === previous.variant ? state
      : { selection: { ...previous, stage, platform, variant }, preflight: draft };
  }
  if (action.type === 'field') {
    if (action.field === 'sourceMode' && !['local', 'ref'].includes(action.value)) return state;
    return { selection: { ...state.selection, [action.field]: action.value, ...(action.field === 'platform' && action.value !== state.selection.platform ? { device: '' } : {}) }, preflight: draft };
  }
  if (action.type === 'links') return { selection: { ...state.selection, links: action.value }, preflight: draft };
  if (action.type === 'checking') return { ...state, preflight: { ...draft, status: 'CHECKING' } };
  if (action.type === 'report') return { ...state, preflight: action.report };
  return { ...state, preflight: { ...draft, status: 'ERROR', message: action.message } };
}

function parseReport(value: unknown): Preflight | null {
  if (!value || typeof value !== 'object') return null;
  const report = value as Partial<Preflight>;
  if ((report.status !== 'READY' && report.status !== 'BLOCKED' && report.status !== 'INCOMPLETE') ||
      !Array.isArray(report.items) || (report.status === 'READY'
        ? typeof report.planDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(report.planDigest)
        : report.planDigest !== null && (typeof report.planDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(report.planDigest)))) return null;
  return { status: report.status, items: report.items, planDigest: report.planDigest ?? null,
    ...(typeof report.commitSha === 'string' && /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(report.commitSha) ? { commitSha: report.commitSha } : {}),
    ...(typeof report.appVersion === 'string' ? { appVersion: report.appVersion } : {}) };
}


const statusLabels: Record<string, string> = { OK: 'Pronto', READY: 'Pronto', WARN: 'Atenção', BLOCKED: 'Falta', MISSING: 'Falta', ERROR: 'Falta', PENDING: '' };
// Each choice says, where it is made: what runs, whether it needs the Runner open, whether the session is followed, and which projects can be linked.
const objectives: { value: Objective; label: string; note: string; facts: string; icon: typeof Code }[] = [
  { value: 'dev', label: kindLabels.dev, note: 'Roda a sua pasta, com recarga ao salvar.', facts: 'Precisa do Runner aberto. Acompanha logs, rede e tela. Projetos ligados: local ou de uma branch.', icon: Code },
  { value: 'branch', label: kindLabels.branch, note: 'Roda uma branch fixa, sem recarga.', facts: 'Precisa do Runner aberto. Acompanha logs, rede e tela. Projetos ligados: local ou de uma branch.', icon: GitBranch },
  { value: 'install', label: 'Instalar o app', note: 'Instala o app completo no aparelho.', facts: 'Funciona sozinho, com o Runner fechado. Não acompanha logs, rede nem tela. Projetos ligados: endereço publicado.', icon: Download },
];
const sourceModeOf = (objective: Objective, origin: Origin): SourceMode => objective === 'dev' || (objective === 'install' && origin === 'file') ? 'local' : 'ref';

function installTarget(item: unknown, catalog: Map<string, PrerequisiteLink>): InstallTarget | null {
  const { id, version, action } = (item && typeof item === 'object' ? item : {}) as { id?: unknown; version?: unknown; action?: { kind?: unknown; installId?: unknown; version?: unknown } };
  if (action?.kind === 'install-tool' && typeof action.installId === 'string') return targetFor(action.installId, typeof action.version === 'string' ? action.version : undefined);
  return typeof id === 'string' && id ? targetFor(catalog.get(planCodes[id])?.installId, typeof version === 'string' ? version : undefined) : null;
}

/** What Ajustes fixes: tools, the Node version and a refused registry; a registry that does not answer is the network's matter. */
const opensSettings = (code: string) => /^(TOOLCHAIN_|NODE_|REGISTRY_AUTH_MISSING)/.test(code);

function diagnostic(item: unknown): { code: string; title: string; status: string; state: string; explanation: string; what: string; quiet: boolean } {
  const fields = item && typeof item === 'object' ? item as { code?: unknown; id?: unknown; status?: unknown; message?: unknown; what?: unknown; quiet?: unknown } : null;
  const rawCode = typeof item === 'string' ? item : fields?.code;
  const code = typeof rawCode === 'string' && codePattern.test(rawCode) ? rawCode : '';
  const id = typeof fields?.id === 'string' && /^[a-zA-Z][a-zA-Z0-9_.-]{0,60}$/.test(fields.id) ? fields.id : '';
  const status = typeof fields?.status === 'string' && ['ok', 'warn', 'missing', 'blocked', 'pending', 'ready', 'error'].includes(fields.status)
    ? fields.status.toUpperCase() : '';
  // The core writes these messages itself (sanitized, no secret values); show them instead of a generic line.
  const message = typeof fields?.message === 'string' ? fields.message : '';
  return {
    code,
    title: checkTitles[id] ?? '',
    status: statusLabels[status] ?? '',
    state: (status === 'READY' ? 'OK' : status).toLowerCase(),
    explanation: status === 'OK' || status === 'READY' ? '' : message,
    what: typeof fields?.what === 'string' ? fields.what : '',
    quiet: fields?.quiet === true,
  };
}

const lastChange = (info: { subject: string; committedAt: string }, unpushed: boolean, branch?: string) =>
  `${branch ? `${branch} · última alteração` : 'Última alteração:'} “${info.subject}” · ${since(info.committedAt)}${unpushed ? ' · ainda não enviada' : ''}`;

function Segmented({ name, label, hint, note, options, value, onChange }: {
  name: string; label: string; hint?: string; note?: string; options: { value: string; label: string; icon?: typeof AppWindow; disabled?: boolean; reason?: string }[]; value: string; onChange(value: string): void;
}) {
  return <fieldset>
    <legend>{label}{hint && <Hint text={hint} label={label} />}</legend>
    <div className="segmented">
      {options.map(option => {
        const Icon = option.icon;
        return <label key={option.value} title={option.disabled ? option.reason : undefined} data-checked={value === option.value} data-disabled={option.disabled || undefined}>
          <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={option.disabled} onChange={() => onChange(option.value)} />
          {Icon && <Icon size={16} aria-hidden="true" />}{option.label}</label>;
      })}
    </div>
    {note && <p className="hint">{note}</p>}
  </fieldset>;
}

function ObjectiveCards({ value, onChange, installDisabled }: { value: Objective; onChange(value: Objective): void; installDisabled: boolean }) {
  return <div className="ns-cards" role="radiogroup" aria-labelledby="new-session-objective">
    {objectives.map(({ value: id, label, note, facts, icon: Icon }) => {
      const disabled = id === 'install' && installDisabled;
      return <label key={id} className="ns-card" data-checked={value === id} data-disabled={disabled || undefined}>
        <input type="radio" name="new-session-objective" value={id} checked={value === id} disabled={disabled} aria-labelledby={`ns-card-${id}`} aria-describedby={`ns-card-${id}-note`} onChange={() => onChange(id)} />
        <Icon size={iconSize.lg} aria-hidden="true" />
        <span className="ns-card-text"><span id={`ns-card-${id}`} className="ns-card-title">{label}</span>
          <span id={`ns-card-${id}-note`} className="ns-card-note">{disabled ? (hostIsMac ? 'Escolha Android ou iPhone para instalar um app pronto.' : 'Escolha Android para instalar um app pronto.') : <>{note} <span className="ns-card-facts">{facts}</span></>}</span></span>
      </label>;
    })}
  </div>;
}

const neither = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} nem ${names.at(-1)}`;
/** Platforms missing for the same reason read as one sentence ("não configura Android nem iPhone"), never the same line once per platform. */
function MissingPlatforms({ items, iosNeedsMac, onHowTo }: { items: { name: string; reason?: string }[]; iosNeedsMac: boolean; onHowTo?: () => void }) {
  if (!items.length && !iosNeedsMac) return null;
  const groups = new Map<string, string[]>();
  for (const item of items) {
    const template = (item.reason ?? `${item.name} não está disponível neste ambiente.`).replace(item.name, '\u0000');
    groups.set(template, [...groups.get(template) ?? [], item.name]);
  }
  const lines = [...groups].map(([template, names]) => template.replace('\u0000', neither(names)));
  return <>
    {lines.map((line, index) => <p className="hint" key={line}>{line}
      {onHowTo && index === lines.length - 1 && <> <button type="button" className="link" onClick={onHowTo}>Como configurar</button></>}</p>)}
    {iosNeedsMac && <p className="hint">O iPhone só está disponível em um Mac.</p>}
  </>;
}

export function NewSession({ active = true, choose, onStarted, onOpen, onPrerequisites, onRequirements, onOpenGuide, installer }: { installer?: Installer; active?: boolean; choose?: { id: string; request: number }; onStarted?: () => void; onOpen?: (id: string) => void; onPrerequisites?: (version?: string) => void; onRequirements?: (focus: RequirementsFocus) => void; onOpenGuide?: (file: string) => void } = {}) {
  const catalog = useCatalog();
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [catalogError, setCatalogError] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [starting, setStarting] = useState(false);
  const [startMessage, setStartMessage] = useState('');
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [devicesFailed, setDevicesFailed] = useState(false);
  const installs = useInstalls();
  const [gitRefs, setGitRefs] = useState<{ repositoryId: string; refs: GitRefs | null } | null>(null);
  const chosen = useRef(0);
  const refTouched = useRef(false), stagePicked = useRef(false);
  const pressed = useRef(false);
  const [linkRows, setLinkRows] = useState<LinkRow[]>([]);
  const [showAllLinks, setShowAllLinks] = useState(false);
  const [pickedProvider, setPickedProvider] = useState<Record<string, string>>({});
  // The version chosen for each linked project ('' is its folder), and what each one's branches and tags are.
  const [linkVersions, setLinkVersions] = useState<Record<string, string>>({});
  const [providerRefs, setProviderRefs] = useState<Record<string, GitRefs | null>>({});
  // What each chosen branch of a linked project offers (its contract's provides name, null without a contract), keyed by linkKey.
  const [linkOffers, setLinkOffers] = useState<Record<string, string | null>>({});
  const [refsTick, setRefsTick] = useState(0);
  const [projectTick, setProjectTick] = useState(0);
  const [versionOptions, setVersionOptions] = useState<{ key: string; manifest: Pick<Repository['manifest'], 'stages' | 'platforms' | 'variants'>; contract?: ContractOptions; noConfiguration?: boolean; unreadable?: string } | null>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const pendingStartId = useRef('');
  const [state, dispatch] = useReducer(reducer, { selection: { ...blankSelection }, preflight: draft });
  const requestId = useRef(0);
  const catalogRequestId = useRef(0);
  const pendingCheck = useRef<number | null>(null);
  const optionCache = useRef(new Map<string, NonNullable<typeof versionOptions>>());
  const [slow, setSlow] = useState(false);
  const startInFlight = useRef(false);
  const { selection, preflight } = state;
  const [objective, setObjective] = useState<Objective>('dev');
  const [origin, setOrigin] = useState<Origin>('branch');
  const fromFile = objective === 'install' && origin === 'file';
  const installFile = useInstallFile(selection.platform === 'ios' ? 'ios' : 'android', next => changeField('platform', next));
  const registered = repositories.find(repo => repo.id === selection.repositoryId);
  const optionsKey = registered ? `${registered.id}\0${selection.sourceMode}\0${selection.sourceMode === 'local' ? '' : selection.ref.trim()}` : '';
  // What can be chosen comes from the contract of the selected version (core `session.options`), not from what registration saw.
  const hasRef = selection.sourceMode !== 'local';
  const validRef = !hasRef || refPattern.test(selection.ref.trim());
  // A version already seen is answered from memory; a new one shows a loading state, never the previous version's choices.
  const resolved = versionOptions?.key === optionsKey ? versionOptions : optionCache.current.get(optionsKey);
  const loadingOptions = Boolean(registered) && validRef && !resolved;
  const contractOptions = resolved?.contract;
  const selected = registered && resolved
    ? { ...registered, manifest: { ...registered.manifest, ...resolved.manifest, ...(contractOptions ? { platforms: { web: {}, android: {}, ios: {} } } : {}) } } : registered;
  const checks = preflight.items.map((item, index) => ({ item, index, ...diagnostic(item) }));
  const options = selected ? optionsFor(selected) : { stages: [], platforms: [], variants: [] };
  const unreadable = resolved?.unreadable;
  const noConfiguration = resolved?.noConfiguration ? true : null;
  const canCheck = !loadingOptions && !noConfiguration && !!selected && !!selection.stage && !!selection.platform && validRef && !loadingCatalog && !catalogError &&
    preflight.status !== 'CHECKING';
  const cellState = (platform: string) => noConfiguration ? { available: false, reason: undefined as string | undefined } : contractOptions ? contractOptions.availability[selection.variant]?.[selection.stage]?.[platform] ?? { available: false } : { available: true };
  const stageName = (stage: string) => {
    const name = contractOptions?.names.environments[stage];
    return name ?? stageLabel(selected?.manifest.stages, stage);
  };
  const variantName = (variant: string) => contractOptions?.names.variants[variant] ?? variant;
  const refs = gitRefs?.repositoryId === selection.repositoryId ? gitRefs.refs : null;

  async function refreshCatalog(next?: string) {
    const current = ++catalogRequestId.current;
    ++requestId.current;
    dispatch({ type: 'report', report: draft }); // Recarregar o catálogo invalida o plano anterior.
    setLoadingCatalog(true);
    try {
      const listed = await window.runner.invoke('catalog.list', {});
      const result = Array.isArray(listed) ? listed.filter(item => !(item && typeof item === 'object' && 'problem' in item)) : listed;
      if (catalogRequestId.current !== current) return;
      if (!Array.isArray(result) || !result.every((item: unknown) =>
        item && typeof item === 'object' && typeof (item as Repository).id === 'string' &&
        (item as Repository).manifest && typeof (item as Repository).manifest.displayName === 'string' &&
        typeof (item as Repository).manifest.stages === 'object' &&
        typeof (item as Repository).manifest.platforms === 'object' &&
        Array.isArray((item as Repository).manifest.variants))) throw new Error('Invalid catalog');
      const loaded = result as Repository[];
      setRepositories(loaded);
      const memory = recall();
      const added = next ? loaded.find(item => item.id === next) : undefined;
      dispatch(added ? { type: 'repository', repository: added, memory } : { type: 'catalog', repositories: loaded, memory });
      setCatalogError('');
    } catch (error) {
      if (catalogRequestId.current === current) setCatalogError(explain(error));
    } finally {
      if (catalogRequestId.current === current) setLoadingCatalog(false);
    }
  }

// biome-ignore lint/correctness/useExhaustiveDependencies: recarrega o catálogo ao abrir ou fechar a tela.
  useEffect(() => {
    if (active) void refreshCatalog();
    else dispatch({ type: 'report', report: draft });
    return () => { ++requestId.current; ++catalogRequestId.current; };
  }, [active]);

  // A project added or removed elsewhere (another window, an agent) reaches the open form at once.
// biome-ignore lint/correctness/useExhaustiveDependencies: `refreshCatalog` is re-created each render and only reads refs and stable setters.
  useEffect(() => window.runner.on(message => { if (message.event === 'catalog.changed' && active) void refreshCatalog(); }), [active]);

  useEffect(() => {
    const repository = choose && chosen.current !== choose.request ? repositories.find(item => item.id === choose.id) : undefined;
    if (!choose || !repository) return;
    chosen.current = choose.request;
    pressed.current = false;
    dispatch({ type: 'repository', repository, memory: recall() });
  }, [choose, repositories]);

  useEffect(() => {
    if (!selection.repositoryId) return;
    remember(selection.repositoryId);
    const saved = objectives.find(item => item.value === lastChoice(selection.repositoryId).objective);
    if (saved) setObjective(saved.value);
  }, [selection.repositoryId]);

// biome-ignore lint/correctness/useExhaustiveDependencies: a troca de projeto devolve a escolha de versão e ambiente à pessoa.
  useEffect(() => {
    refTouched.current = false; stagePicked.current = false;
  }, [selection.repositoryId]);

  // The branches and tags are read again when the screen comes back, the window regains focus or the project changes: the folder may have changed branch meanwhile.
  useEffect(() => {
    const bump = () => setRefsTick(tick => tick + 1);
    window.addEventListener('focus', bump);
    return () => window.removeEventListener('focus', bump);
  }, []);
// biome-ignore lint/correctness/useExhaustiveDependencies: refsTick e active são os gatilhos da releitura.
  useEffect(() => {
    const id = selection.repositoryId;
    if (!id || !active) { if (!id) setGitRefs(null); return; }
    let live = true;
    window.runner.invoke('git.branches', { repositoryId: id }).then(
      result => { const found = result as Partial<GitRefs> | null; if (live) setGitRefs({ repositoryId: id, refs: Array.isArray(found?.branches) && Array.isArray(found?.tags) ? found as GitRefs : null }); },
      () => { if (live) setGitRefs({ repositoryId: id, refs: null }); });
    return () => { live = false; };
  }, [selection.repositoryId, active, refsTick]);

  // Typing a version waits for the person to stop; a click (mode, project, a branch from the list) asks at once.
  const typedRef = hasRef && !(refs?.branches ?? []).some(item => item.name === selection.ref.trim()) && !(refs?.tags ?? []).some(item => item.name === selection.ref.trim());
// biome-ignore lint/correctness/useExhaustiveDependencies: optionsKey já resume projeto, modo e versão; active pede a leitura de novo quando a tela volta.
  useEffect(() => {
    if (!active || !registered || !validRef || optionCache.current.has(optionsKey)) return;
    let live = true;
    const wait = setTimeout(() => {
      window.runner.invoke('session.options', { repositoryId: registered.id, sourceMode: selection.sourceMode, ...(selection.sourceMode === 'local' ? {} : { ref: selection.ref.trim() }) }).then(
        result => { const found = result as (Pick<Repository['manifest'], 'stages' | 'platforms' | 'variants'> & { contract?: ContractOptions; noConfiguration?: boolean; unreadable?: string }) | null;
          if (!found?.stages) { if (live) setVersionOptions({ key: optionsKey, manifest: registered.manifest }); return; }
          const next = { key: optionsKey, manifest: found, ...(found.contract ? { contract: found.contract } : {}), ...(found.noConfiguration ? { noConfiguration: true } : {}), ...(found.unreadable ? { unreadable: found.unreadable } : {}) };
          if (live) { optionCache.current.set(optionsKey, next); setVersionOptions(next); } },
        () => { if (live) setVersionOptions({ key: optionsKey, manifest: registered.manifest }); });
    }, typedRef ? 250 : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [optionsKey, validRef, active, projectTick]);
  // The project's folder changed (checkout, pull, commit, project file): what was read from it is dropped and read again at once.
  useEffect(() => window.runner.on(message => {
    if (message.event !== 'project.changed') return;
    const id = (message.payload as { repositoryId?: string } | undefined)?.repositoryId;
    if (!id) return;
    for (const key of optionCache.current.keys()) if (key.startsWith(`${id}\0`)) optionCache.current.delete(key);
    setRefsTick(tick => tick + 1); setProjectTick(tick => tick + 1);
  }), []);
  // The cache only lives while the screen is in use: leaving it, where a configuration may be saved, starts clean and coming back reads the version again.
  useEffect(() => { if (!active) optionCache.current.clear(); }, [active]);
  // A short wait shows nothing; only a real one shows the placeholder, so quick answers do not flash.
// biome-ignore lint/correctness/useExhaustiveDependencies: optionsKey é o gatilho: cada consulta nova reinicia a espera do indicador.
  useEffect(() => {
    setSlow(false);
    if (!loadingOptions) return;
    const timer = setTimeout(() => setSlow(true), 150);
    return () => clearTimeout(timer);
  }, [loadingOptions, optionsKey]);

// biome-ignore lint/correctness/useExhaustiveDependencies: reavalia a plataforma quando ambiente, variante ou plataforma mudam.
  useEffect(() => {
    if (!contractOptions || cellState(selection.platform).available) return;
    const platforms = platformsForHost(['web', 'android', 'ios']);
    const next = platforms.find(platform => cellState(platform).available);
    if (next) { dispatch({ type: 'field', field: 'platform', value: next }); return; }
    // The default environment configures nothing on this computer: start on the first one that runs, unless the person chose it.
    const runnable = !stagePicked.current && firstRunnable(contractOptions.availability, selection.variant, platforms);
    if (runnable) { dispatch({ type: 'field', field: 'stage', value: runnable.stage }); dispatch({ type: 'field', field: 'platform', value: runnable.platform }); }
  }, [contractOptions, selection.stage, selection.variant, selection.platform]);

// biome-ignore lint/correctness/useExhaustiveDependencies: só quando as opções resolvidas mudam; comparar com registered a cada render reaplicaria o projeto.
  useEffect(() => { if (selected && selected !== registered) dispatch({ type: 'options', repository: selected }); }, [resolved]);

// biome-ignore lint/correctness/useExhaustiveDependencies: só quando a lista de versões ou o modo mudam; refTouched protege a escolha da pessoa.
  useEffect(() => {
    const current = refs?.current?.name;
    if (current && !refTouched.current && selection.sourceMode === 'ref' && selection.ref !== current) dispatch({ type: 'field', field: 'ref', value: current });
  }, [refs, selection.sourceMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a falha de antes vale só para a escolha em que aconteceu.
  useEffect(() => { setStartMessage(''); },
    [selection.repositoryId, selection.stage, selection.platform, selection.variant, selection.sourceMode, selection.ref, selection.device]);

  useEffect(() => window.runner.on(message => {
    if (message.event !== 'session.changed' || message.payload?.id !== pendingStartId.current) return;
    if (message.payload.state === 'FAILED') {
      const reason = message.payload.reason;
      setStartMessage(messageFor(reason || 'CORE_FAILURE'));
      pendingStartId.current = '';
    } else if (message.payload.state === 'RUNNING' || message.payload.state === 'STOPPED') pendingStartId.current = '';
  }), []);

  function changeRepository(id: string) {
    ++requestId.current;
    pressed.current = false;
    dispatch({ type: 'repository', repository: repositories.find(repo => repo.id === id), memory: recall() });
  }

  // The device the Runner will use: the chosen one, else the first running Android device.
  const androidTarget = selection.platform === 'android' ? devices?.find(device => device.id === selection.device) ??
    (selection.device ? undefined : devices?.find(device => device.state === 'ATTACHED' && !device.physical)) : undefined;
  const hasWorkProfile = Boolean(androidTarget?.profiles?.some(profile => profile.kind === 'work'));
  const androidUser = hasWorkProfile ? selection.androidUser || 'personal' : '';

  function chooseObjective(value: Objective) {
    setObjective(value);
    if (selection.repositoryId) remember(selection.repositoryId, { objective: value });
  }

  function changeField(field: Exclude<keyof Selection, 'links'>, value: string) {
    ++requestId.current;
    pressed.current = false;
    if (field === 'ref') refTouched.current = true;
    if (field === 'stage') stagePicked.current = true;
    if ((field === 'platform' || field === 'stage') && selection.repositoryId) remember(selection.repositoryId, { [field]: value });
    dispatch({ type: 'field', field, value });
  }

  // The objective (and, installing, its origin) decides how the code is read; a project change that resets the mode is brought back to it.
  const wantedMode = sourceModeOf(objective, origin);
// biome-ignore lint/correctness/useExhaustiveDependencies: só quando o modo pedido ou o atual divergem.
  useEffect(() => { if (selection.sourceMode !== wantedMode) changeField('sourceMode', wantedMode); }, [wantedMode, selection.sourceMode]);
  // Installing needs a device: the web has none.
  useEffect(() => { if (selection.platform === 'web' && objective === 'install') setObjective('dev'); }, [selection.platform, objective]);

  // Another registered project that offers an address (a remote, an API) the project requires can be linked to this one,
  // running or not: the Runner starts it when it is not. The plan checks whether the project accepts it. Native too, in Desenvolver and Testar uma branch, where the app loads the dev server; an installed app uses the published address.
  const canLink = Boolean(selection.repositoryId) && !fromFile && objective !== 'install';
  const linkDecided = useRef('');
  const acceptsLocalRemote = canLink && linkRows.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: preflight.status refaz a busca; links e ref não devem rebuscar a cada mudança.
  useEffect(() => {
    if (!canLink) { setLinkRows([]); return; }
    let live = true;
    window.runner.invoke('session.linkable', { repositoryId: selection.repositoryId, sourceMode: selection.sourceMode, ...(hasRef ? { ref: selection.ref.trim() } : {}) }).then(list => {
      if (!live || !Array.isArray(list)) return;
      const rows = (list as LinkRow[]).filter(row => typeof row?.name === 'string' && Array.isArray(row.providers));
      setLinkRows(rows);
      setPickedProvider(current => Object.fromEntries(rows.map(row => [row.name, row.providers.some(item => item.repositoryId === current[row.name]) ? current[row.name] : (row.providers.find(item => item.running.length) ?? row.providers[0])?.repositoryId ?? ''])));
      const remembered = recall().projects?.[selection.repositoryId]?.links ?? {};
      setLinkVersions(current => ({ ...remembered, ...current }));
      // "Seu código" comes on only when a single project offers the name and it already runs in the version remembered for it; with two or more the person chooses. Once the person decides for this project, that decision stays.
      const defaults = rows.filter(row => row.providers.length === 1 && runsIn(row.providers[0], remembered[row.providers[0].repositoryId] ?? '')).map(row => linkTo(row.providers[0].repositoryId, remembered[row.providers[0].repositoryId] ?? ''));
      if (defaults.length && !selection.links.length && linkDecided.current !== selection.repositoryId) dispatch({ type: 'links', value: defaults });
    }, () => { if (live) setLinkRows([]); });
    return () => { live = false; };
  }, [canLink, selection.repositoryId, selection.sourceMode, selection.ref, preflight.status, active, refsTick]);
  const decideLinks = (value: Link[]) => { linkDecided.current = selection.repositoryId; dispatch({ type: 'links', value }); };
  const pickedIds = linkRows.map(row => (row.providers.find(item => item.repositoryId === pickedProvider[row.name]) ?? row.providers[0])?.repositoryId).join(',');
// biome-ignore lint/correctness/useExhaustiveDependencies: pickedIds resume as linhas; a releitura segue a tela e a janela.
  useEffect(() => {
    if (!pickedIds || !active) return;
    let live = true;
    for (const id of pickedIds.split(',')) {
      window.runner.invoke('git.branches', { repositoryId: id }).then(
        result => { const found = result as Partial<GitRefs> | null; if (live) setProviderRefs(current => ({ ...current, [id]: Array.isArray(found?.branches) && Array.isArray(found?.tags) ? found as GitRefs : null })); },
        () => { if (live) setProviderRefs(current => ({ ...current, [id]: null })); });
    }
    return () => { live = false; };
  }, [pickedIds, active, refsTick]);
  const linkedRefs = JSON.stringify(selection.links.filter(link => link.sourceMode === 'ref' && link.ref).map(link => linkKey(link.repositoryId, link.ref ?? '')));
// biome-ignore lint/correctness/useExhaustiveDependencies: linkedRefs resume as versões escolhidas; refsTick relê quando a janela volta.
  useEffect(() => {
    let live = true;
    for (const key of JSON.parse(linkedRefs) as string[]) {
      const [repositoryId, ref] = JSON.parse(key) as [string, string];
      // A failed read stays unknown: the row never blocks on a doubt, and the plan names the real cause.
      window.runner.invoke('session.options', { repositoryId, sourceMode: 'ref', ref }).then(
        result => {
          const options = result as { contract?: { provides?: { name?: string } | null }; noConfiguration?: boolean } | null;
          const offer = options?.contract ? options.contract.provides?.name ?? '' : options?.noConfiguration ? null : undefined;
          if (live && offer !== undefined) setLinkOffers(current => ({ ...current, [key]: offer }));
        },
        () => {});
    }
    return () => { live = false; };
  }, [linkedRefs, refsTick]);
  const blockedLink = canLink && selection.links.some(link => {
    const row = linkRows.find(item => item.providers.some(provider => provider.repositoryId === link.repositoryId));
    return Boolean(row && link.sourceMode === 'ref' && linkMismatch(linkOffers[linkKey(link.repositoryId, link.ref ?? '')], row, ''));
  });

  // Native targets: running devices first, then emulators/simulators the Runner can boot. The list is read again when the window regains focus
  // (a phone plugged in or out meanwhile), and a chosen device that is no longer listed stays chosen (shown as unavailable; the plan blocks with its cause): the Runner never swaps it for another.
  const [devicesTick, setDevicesTick] = useState(0);
  useEffect(() => {
    return watchDevices(() => setDevicesTick(tick => tick + 1), selection.platform);
  }, [selection.platform]);
  useEffect(() => { setDevices(null); setDevicesFailed(false); }, [selection.platform]);
// biome-ignore lint/correctness/useExhaustiveDependencies: devicesTick e active são os gatilhos da releitura.
  useEffect(() => {
    if (selection.platform !== 'android' && selection.platform !== 'ios') return;
    if (!active) return;
    let live = true;
    window.runner.invoke('devices.list', { platform: selection.platform }).then(
      list => {
        if (!live) return;
        const found = Array.isArray(list) ? list as Device[] : [];
        setDevices(found);
        setDevicesFailed(false);
      },
      () => { if (live) { setDevices([]); setDevicesFailed(true); } });
    return () => { live = false; };
  }, [selection.platform, active, devicesTick]);

  // The commit a Branch session would run is resolved as the plan does, not read from local references that may predate the remote.
  const [resolvedCommit, setResolvedCommit] = useState<{ ref: string; subject: string; committedAt: string; unpushed: boolean } | null>(null);
// biome-ignore lint/correctness/useExhaustiveDependencies: refsTick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!active || selection.sourceMode !== 'ref' || !selection.repositoryId || !selection.ref.trim()) return;
    let live = true;
    const ref = selection.ref.trim();
    window.runner.invoke('git.branches', { repositoryId: selection.repositoryId, resolve: ref }).then(
      result => { const found = (result as { resolved?: { subject?: unknown; committedAt?: unknown; unpushed?: unknown } } | null)?.resolved;
        if (live) setResolvedCommit(typeof found?.subject === 'string' && typeof found.committedAt === 'string' ? { ref, subject: found.subject, committedAt: found.committedAt, unpushed: found.unpushed === true } : null); },
      () => { if (live) setResolvedCommit(null); });
    return () => { live = false; };
  }, [selection.repositoryId, selection.sourceMode, selection.ref, active, refsTick]);

  async function start(intent: object, digest: string, request: number) {
    if (startInFlight.current || requestId.current !== request) return;
    startInFlight.current = true;
    setStarting(true);
    setStartMessage('');
    try {
      const accepted = await window.runner.invoke('session.start', {
        intent, planDigest: digest,
      });
      if (!accepted || typeof accepted !== 'object' || typeof (accepted as { id?: unknown }).id !== 'string') throw new Error('Invalid session');
      pendingStartId.current = (accepted as { id: string }).id;
      if ((accepted as { existing?: unknown }).existing === true) onOpen?.((accepted as { id: string }).id); else onStarted?.();
      dispatch({ type: 'report', report: draft });
    } catch (error) {
      const { code } = errorOf(error);
      setStartMessage(messageFor(code));
    } finally { startInFlight.current = false; setStarting(false); }
  }

  const intentOf = (withLinks = true) => ({
    repositoryId: selection.repositoryId,
    stage: selection.stage,
    platform: selection.platform,
    variant: selection.variant,
    sourceMode: selection.sourceMode,
    ...(hasRef ? { ref: selection.ref.trim() } : {}),
    ...(selection.platform !== 'web' && selection.device ? { device: selection.device } : {}),
    ...(androidUser ? { androidUser } : {}),
    ...(withLinks && acceptsLocalRemote && selection.links.length ? { links: selection.links } : {}),
  });

  /** Starts the install of the Branch with no session and goes on: the app stays on the device, complete, and works without the Runner. Progress and result are the operation's own, in the list. */
  async function installBranch() {
    if (!canCheck) return;
    setStartMessage('');
    try { onOpen?.((await startInstall({ intent: intentOf(false) })).id); }
    catch (error) {
      const { code } = errorOf(error);
      setStartMessage(messageFor(code));
    }
  }
  /** Verifies the selection; it only goes on to start when the person had already pressed Iniciar (`begin`). */
  async function check(begin: boolean) {
    if (!canCheck || startInFlight.current || pendingCheck.current === requestId.current) return;
    const current = ++requestId.current;
    pendingCheck.current = current;
    setStartMessage('');
    const payload = objective === 'install' ? { ...intentOf(false), install: true } : intentOf();
    dispatch({ type: 'checking' });
    try {
      const report = parseReport(await window.runner.invoke('session.plan', payload));
      if (requestId.current === current) {
        dispatch(report ? { type: 'report', report } : { type: 'error' });
        if (report?.status === 'READY' && report.planDigest && begin) await start(payload, report.planDigest, current);
      }
    } catch (err) {
      if (requestId.current === current) dispatch({ type: 'error', message: explain(err) });
    } finally { if (pendingCheck.current === current) pendingCheck.current = null; }
  }

  const findCommit = async (sha: string, repositoryId = selection.repositoryId) => ((await window.runner.invoke('git.branches', { repositoryId, find: sha })) as { commit: CommitInfo | null }).commit;
  const change = selection.sourceMode === 'local'
    ? refs?.current && `${lastChange(refs.current, refs.current.unpushed === true, refs.current.name)}${refs.changes ? ` · ${refs.changes} ${refs.changes === 1 ? 'alteração sem commit' : 'alterações sem commit'}` : ''}`
    : resolvedCommit?.ref === selection.ref ? lastChange(resolvedCommit, resolvedCommit.unpushed) : '';
  const empty = !loadingCatalog && repositories.length === 0 && !catalogError;
  const visible = checks.filter(check => check.state !== 'pending');
  const done = visible.filter(check => (check.state === 'ok' || check.state === 'ready') && !check.quiet);
  const open = visible.filter(check => !done.includes(check) && !((check.state === 'ok' || check.state === 'ready') && check.quiet));
  const missing = open.filter(check => check.status === 'Falta').length;
  let settingsShown = false;
  const rowFor = ({ item, index, code, title, status, state, explanation, what }: typeof checks[number]) => {
    const fixes = status === 'Pronto' ? [] : planActionsOf(item);
    const target = status === 'Pronto' ? null : installer ? installTarget(item, catalog) : null;
    const buttons = fixes.map(fix => <PlanAction key={fix.label} action={fix} onDone={() => { if (fix.kind !== 'start-project') void check(pressed.current); }}
      onStartProject={id => dispatch({ type: 'repository', repository: repositories.find(repo => repo.id === id), memory: recall() })} />);
    const action = buttons.length ? buttons
      : target && installer ? <InstallTool target={target} installer={installer} />
        : status !== 'Pronto' && !settingsShown && opensSettings(code) ? (settingsShown = true, <button type="button" onClick={() => onPrerequisites?.()}>Abrir Ajustes</button>) : null;
    return <CheckRow key={`${index}-${code}`} state={state === 'ready' ? 'ok' : state} label={status} title={title || 'Verificação do projeto'} action={action}>{what && <span><LongText text={what} /></span>}{explanation && <span><LongText text={explanation} /></span>}</CheckRow>;
  };
  const emulatorMissing = selection.platform === 'android' && devices?.some(device => device.state === 'IMAGE_MISSING');
  const native = selection.platform === 'android' || selection.platform === 'ios';
  const installing = objective === 'install';
  const usedDevice = fromFile ? installFile.devices?.find(device => device.id === installFile.device)
    : native ? devices?.find(device => device.id === selection.device) ?? (selection.device ? undefined : devices?.find(device => device.state === 'ATTACHED' && !device.physical)) : undefined;
  const onDevice = usedDevice ? `no ${usedDevice.name}` : 'no aparelho';
  const refName = selection.ref.trim() || 'a branch escolhida';
  const linked = acceptsLocalRemote && selection.links.length ? selection.links.length : 0;
  const linkedNote = linked ? ` ${linked === 1 ? 'O projeto ligado inicia junto.' : `Os ${linked} projetos ligados iniciam juntos.`}` : '';
  const noDevices = native && !devicesFailed && devices !== null && devices.length === 0;
  const replacesApp = objective === 'branch' && native && !noDevices;
  const sentence = !selected ? 'Escolha um projeto para começar.'
    : objective === 'dev' ? (native
      ? `Roda o projeto do seu código e abre o app ${onDevice} com Live Reload: cada alteração salva aparece na hora. O app depende do Runner aberto.${linkedNote}`
      : `Roda o projeto do seu código e abre no navegador com Live Reload: cada alteração salva aparece na hora.${linkedNote}`)
    : objective === 'branch' ? (native
      ? `Roda ${refName} ${onDevice}, sem recarga, e abre a sessão com console, rede e tela. O app depende do Runner aberto.${linkedNote}`
      : `Gera o app de ${refName} e abre a sessão no navegador com console, rede e tela.${linkedNote}`)
    : fromFile ? `Instala o arquivo escolhido ${onDevice}, sem sessão.`
    : noDevices ? `Gera o app de ${refName}, sem sessão. Sem aparelho disponível, o Runner não instala.`
    : `Gera o app de ${refName} e instala ${onDevice}, sem sessão. O app funciona sem o Runner.`;
  const deviceLine = !native ? '' : fromFile ? usedDevice?.name ?? '' : selection.device ? usedDevice?.name ?? '' : usedDevice ? `${usedDevice.name} (automático)` : 'Automático';
  const stageShown = options.stages.length > 1 || !selection.stage;
  const configured = !noConfiguration && !loadingOptions;
  const detailed = fromFile || hasRef || Boolean(change) || native || (configured && (stageShown || options.variants.length > 0)) || (canLink && linkRows.length > 0);
  const selectedDevice = devices?.find(device => device.id === selection.device);
  const deviceTools = native && !fromFile && (selection.platform === 'android' || selection.platform === 'ios') ? <span className="device-tools-row">
    <CreateDevice platform={selection.platform} {...(installer ? { installer } : {})} onCreated={(device, { select }) => { if (select) changeField('device', device.id); setDevicesTick(tick => tick + 1); }} />
    {selectedDevice?.created && <DeleteDevice platform={selection.platform} device={selectedDevice} onDeleted={() => { changeField('device', ''); setDevicesTick(tick => tick + 1); }} />}</span> : null;
  const installBlocked = installing && !fromFile && (!devices?.length);
  // The core resolves this exact install once per choice (it reads the file and the devices); what is in progress or ended with it comes from the list the screen already follows.
  const installRequest = installing ? (fromFile ? (installFile.file && installFile.device && !installFile.problem ? { path: installFile.file, device: installFile.device } : null)
    : canCheck && !installBlocked ? { intent: intentOf(false) } : null) : null;
  const matchKey = installRequest ? JSON.stringify(installRequest) : '';
  const [resolvedInstall, setResolvedInstall] = useState<{ key: string; ask: InstallAsk }>();
  useEffect(() => {
    if (!matchKey || !active) return;
    let live = true;
    askInstall(JSON.parse(matchKey)).then(ask => { if (live) setResolvedInstall({ key: matchKey, ask }); }, () => {});
    return () => { live = false; };
  }, [matchKey, active]);
  // Another choice drops the answer at once: it belongs to the choice that was asked.
  const installMatch = useMemo(() => resolvedInstall && resolvedInstall.key === matchKey && matchKey ? metBy(resolvedInstall.ask, installs.operations) : { running: null, last: null }, [resolvedInstall, matchKey, installs.operations]);
  // The session in progress that already is exactly this choice, as the core says: the button opens it instead of starting a second one. It is asked again when the choice or any session changes.
  const sessionKey = !installing && canCheck && selected ? JSON.stringify(intentOf()) : '';
  const [matchedSession, setMatchedSession] = useState<{ key: string; id: string }>();
  const [sessionsTick, setSessionsTick] = useState(0);
  useEffect(() => {
    const states = new Map<string, string>();
    return window.runner.on(message => {
      const { id, state } = (message.payload ?? {}) as { id?: string; state?: string };
      if (message.event !== 'session.changed' || !id || !state || states.get(id) === state) return;
      states.set(id, state);
      setSessionsTick(tick => tick + 1);
    });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a session starting, stopping or changing state changes the answer.
  useEffect(() => {
    if (!sessionKey || !active) return;
    let live = true;
    window.runner.invoke('session.match', JSON.parse(sessionKey)).then(found => { if (live) setMatchedSession({ key: sessionKey, id: typeof (found as { running?: { id?: unknown } } | null)?.running?.id === 'string' ? (found as { running: { id: string } }).running.id : '' }); }, () => { if (live) setMatchedSession(undefined); });
    return () => { live = false; };
  }, [sessionKey, active, starting, sessionsTick]);
  const runningSession = matchedSession?.key === sessionKey && sessionKey ? matchedSession.id : '';
  const installRunning = installing && installMatch.running !== null;
  const opensRunning = runningSession !== '';
  const busy = starting || preflight.status === 'CHECKING' || installRunning;
  const press = () => {
    if (opensRunning) { onOpen?.(runningSession); return; }
    if (fromFile) { void installFile.install().then(id => { if (id) onOpen?.(id); }); return; }
    if (installing) { void installBranch(); return; }
    pressed.current = true; void check(true);
  };
  const disabled = installRunning || (opensRunning ? false : fromFile ? !installFile.ready : installing ? !canCheck || starting || installBlocked : !canCheck || starting || blockedLink);
  const lastInstall = installing ? installMatch.running ?? installMatch.last : null;
  const waitingBehind = lastInstall !== null && lastInstall.state === 'QUEUED' && installs.operations.some(item => item.id !== lastInstall.id && item.key === lastInstall.key && isActive(item));
  return <section aria-label="Nova sessão" className="new-session">
    {empty && <div className="empty-state"><FolderGit2 className="empty-icon" aria-hidden="true" />
      <h3>Nenhum projeto ainda</h3>
      <p>Escolha a pasta de um projeto Git deste computador.</p>
      <AddProject onAdded={id => { void refreshCatalog(id); }} /></div>}
    {!empty && loadingCatalog && repositories.length === 0 && <Skeleton label="Carregando seus projetos…" rows={8} />}
    {!empty && !(loadingCatalog && repositories.length === 0) && <>
    {catalogError && <p role="alert">{catalogError}</p>}
    <div className="ns-layout">
    <div className="ns-form">
    <div className="ns-section">
      <h3 className="ns-title">Projeto</h3>
      {(repositories.length > 0 || Boolean(catalogError)) && <div className="field field-wide"><label htmlFor="new-session-repository" className="sr-only">Projeto</label>
        <select id="new-session-repository" value={selection.repositoryId} disabled={loadingCatalog}
          onChange={event => changeRepository(event.target.value)}>
          <option value="">Selecione um projeto</option>
          {repositories.map(repo => <option key={repo.id} value={repo.id}>{repo.manifest.displayName}</option>)}
        </select>
      </div>}
      {selected && <>
      {loadingOptions && slow && <Skeleton label="Carregando as opções desta versão…" rows={3} />}
      {configured && <Segmented name="new-session-platform" label="Plataforma" value={selection.platform} onChange={value => changeField('platform', value)}
        options={platformsForHost(options.platforms).map(platform => ({ value: platform, label: platformLabels[platform] ?? platform, icon: platformIcons[platform] ?? AppWindow, disabled: !cellState(platform).available, reason: cellState(platform).reason }))} />}
      {!loadingOptions && unreadable && <div className="notice" data-tone="warn" role="status">A configuração desta versão não pôde ser lida: {unreadable.replace(/\.?$/, '.')} Aparece o que o cadastro conhecia; corrija o arquivo em Projetos.
        {onRequirements && <> <button type="button" className="link" onClick={() => onRequirements({ kind: 'project', repositoryId: selection.repositoryId, stage: selection.stage, tab: 'config' })}>Abrir configuração</button></>}</div>}
      {!loadingOptions && (noConfiguration ? <p className="hint">Esta branch não tem configuração.{onRequirements && <> <button type="button" className="link" onClick={() => onRequirements({ kind: 'project', repositoryId: selection.repositoryId, stage: selection.stage, tab: 'config' })}>Criar configuração</button></>}{onOpenGuide && <> <button type="button" className="link" onClick={() => onOpenGuide('arquivo-do-projeto.md')}>Como configurar</button></>}</p>
        : <MissingPlatforms items={platformsForHost(options.platforms).filter(platform => !cellState(platform).available).map(platform => ({ name: platformLabels[platform] ?? platform, reason: cellState(platform).reason }))}
          iosNeedsMac={options.platforms.includes('ios') && !hostIsMac} onHowTo={onOpenGuide && (() => onOpenGuide('arquivo-do-projeto.md'))} />)}
      </>}
    </div>
    {selected && <>
    <div className="ns-section">
      <h3 className="ns-title" id="new-session-objective">O que você quer fazer</h3>
      <ObjectiveCards value={objective} onChange={chooseObjective} installDisabled={!native} />
      {installing && <Segmented name="new-session-origin" label="Origem" value={origin} onChange={value => setOrigin(value as Origin)}
        options={[{ value: 'branch', label: 'De uma branch' }, { value: 'file', label: 'De um arquivo' }]} />}
    </div>
    {detailed && <div className="ns-section">
      <h3 className="ns-title">Detalhes</h3>
      {fromFile ? <InstallFile state={installFile} {...(installer ? { installer } : {})} /> : <>
      {hasRef && <div className="field"><label htmlFor="new-session-ref">Branch ou tag</label>
        <RefPicker id="new-session-ref" key={selection.repositoryId} branches={refs?.branches ?? []} tags={refs?.tags ?? []} value={selection.ref}
          onChange={value => changeField('ref', value)} findCommit={findCommit} />
        {!validRef && <p role="alert">Escolha uma branch ou tag da lista.</p>}</div>}
      {change && <p className="last-change">{change}</p>}
      {configured && (stageShown || options.variants.length > 0) && <div className="fields">
      {stageShown && <div className="field"><label htmlFor="new-session-stage">Ambiente</label>
        <select id="new-session-stage" value={selection.stage} onChange={event => changeField('stage', event.target.value)}>
          {!selection.stage && <option value="">Escolha um ambiente</option>}
          {options.stages.map(stage => <option key={stage} value={stage}>{stageName(stage)}</option>)}
        </select></div>}
      {options.variants.length > 0 && <div className="field"><span className="label-row"><label htmlFor="new-session-variant">Variante</label>
        <Hint label="Variante" text="Versão do app a gerar, como a marca ou o público." /></span>
        <select id="new-session-variant" value={selection.variant} onChange={event => changeField('variant', event.target.value)}>
          {options.variants.map(variant => <option key={variant} value={variant}>{variantName(variant)}</option>)}
        </select></div>}
      </div>}
      {native && devicesFailed && <div className="notice" data-tone="warn" role="alert">O Runner não conseguiu listar os aparelhos.{' '}
        <button type="button" className="link" onClick={() => setDevicesTick(tick => tick + 1)}>Tentar de novo</button></div>}
      {native && !devicesFailed && (devices === null || devices.length > 0
        ? <div className="field"><label htmlFor="new-session-device">Aparelho</label>
          <select id="new-session-device" value={selection.device} disabled={devices === null} onChange={event => changeField('device', event.target.value)}>
            <option value="">{devices === null ? 'Procurando…' : !selection.device && usedDevice && (devices?.filter(device => deviceUsable(device.state)).length ?? 0) > 1 ? `Automático (${usedDevice.name})` : 'Automático'}</option>
            {devices && selection.device && !devices.some(device => device.id === selection.device) && <option value={selection.device} disabled>Aparelho escolhido (indisponível agora)</option>}
            {devices?.map(device => <option key={device.id} value={device.id} disabled={!deviceUsable(device.state)}>{deviceLabel(device)}{deviceNote(device.state)}</option>)}
          </select>
          {emulatorMissing && installer && targetFor('android-emulator') && <InstallTool target={targetFor('android-emulator')!} installer={installer} />}
          {deviceTools}</div>
        : <p className="hint">{objective === 'branch' ? 'Nenhum aparelho conectado. O Runner só vai gerar o app.' : `Nenhum aparelho disponível. ${selection.platform === 'ios' ? 'Abra um Simulador ou conecte um iPhone' : 'Ligue um emulador ou conecte um aparelho'}${objective === 'dev' ? ' para usar o Live Reload' : ''}.`}{deviceTools && <>{' '}{deviceTools}</>}</p>)}
      {hasWorkProfile && <Segmented name="new-session-android-user" label="Instalar no perfil" value={androidUser} onChange={value => changeField('androidUser', value)}
        options={[{ value: 'work', label: 'Trabalho' }, { value: 'personal', label: 'Pessoal' }]} />}
      {canLink && linkRows.length > 0 && <fieldset className="link-rows" aria-label="Projetos ligados"><legend>Projetos ligados</legend>
        {(showAllLinks ? linkRows : linkRows.slice(0, 4)).map(row => {
          const ids = row.providers.map(item => item.repositoryId);
          const picked = row.providers.find(item => item.repositoryId === pickedProvider[row.name]) ?? row.providers[0];
          const others = selection.links.filter(link => !ids.includes(link.repositoryId));
          const onCode = selection.links.some(link => link.repositoryId === picked.repositoryId);
          const ref = linkVersions[picked.repositoryId] ?? '';
          const running = runsIn(picked, ref);
          const id = `link-${row.name.replace(/[^a-z0-9]+/gi, '-')}`;
          const pick = (repositoryId: string, next: string) => {
            setLinkVersions(current => { const merged = { ...current, [repositoryId]: next }; remember(selection.repositoryId, { links: merged }); return merged; });
            if (selection.links.some(link => link.repositoryId === repositoryId)) decideLinks([...selection.links.filter(link => link.repositoryId !== repositoryId), linkTo(repositoryId, next)]);
          };
          const providerRef = providerRefs[picked.repositoryId];
          const mismatch = onCode && ref ? linkMismatch(linkOffers[linkKey(picked.repositoryId, ref)], row, picked.label) : '';
          return <div className="link-row" key={row.name}>
            <span className="link-name"><span id={id}>{picked.label}</span>
              {(running || onCode) && <span className="link-status">{running ? 'em execução' : 'inicia com a sessão'}</span>}</span>
            <select className="link-choice" aria-label={`De onde vem ${picked.label}`} value={onCode ? 'local' : 'published'}
              onChange={event => decideLinks(event.target.value === 'local' ? [...others, linkTo(picked.repositoryId, ref)] : others)}>
              <option value="local">Seu código</option><option value="published">Endereço publicado</option></select>
            {row.providers.length > 1 && <select className="link-source" aria-label={`Projeto que oferece ${picked.label}`} value={picked.repositoryId} onChange={event => {
              setPickedProvider(current => ({ ...current, [row.name]: event.target.value }));
              if (onCode) decideLinks([...others, linkTo(event.target.value, linkVersions[event.target.value] ?? '')]);
            }}>{row.providers.map(item => <option key={item.repositoryId} value={item.repositoryId}>de {item.name}</option>)}</select>}
            {onCode && <span className="link-version"><RefPicker id={`${id}-version`} key={picked.repositoryId} branches={providerRef?.branches ?? []} tags={providerRef?.tags ?? []} value={ref} display={ref || folderText(picked)}
              label={`Versão de ${picked.label}`} placeholder="Buscar versão" local={{ label: picked.current.branch ? `${picked.current.branch} · local` : 'Pasta local' }} onChange={next => pick(picked.repositoryId, next)}
              findCommit={sha => findCommit(sha, picked.repositoryId)} /></span>}
            {mismatch && <p className="link-fact" role="alert" data-testid="link-mismatch">{mismatch} Escolha outra versão ou use o endereço publicado.</p>}
            {picked.running.length > 0 &&<div className="hint link-fact" data-testid="link-fact">
              {onCode && running && <>Rodando: {runningFact(picked.running.find(item => sameRef(item, ref))!)}. Vai usar a que já está rodando.</>}
              {onCode && !running && <>Rodando em outra versão: {picked.running.map(runningFact).join('; ')}. Ela continua rodando.</>}
              {!onCode && <><span>Continua rodando: {picked.running.map(runningFact).join('; ')}. Não afeta este app, que usa o endereço dele.</span>
                {picked.running.map(item => <PlanAction key={item.id} action={{ kind: 'stop-session', sessionId: item.id, label: 'Parar', project: picked.label, users: item.users ?? [] }} onDone={() => setRefsTick(tick => tick + 1)} />)}</>}
            </div>}
          </div>;
        })}
        {linkRows.length > 4 && !showAllLinks && <button type="button" className="link" onClick={() => setShowAllLinks(true)}>Ver todos ({linkRows.length})</button>}
      </fieldset>}
      </>}
    </div>}
    </>}
    </div>
    <div className="ns-side">
    <aside className="ns-summary" aria-label="Resumo">
      <h3 className="ns-title">Resumo</h3>
      {selected && <>
      <SessionFacts row={{ id: '', state: '', kind: kindLabels[objective], label: selected.manifest.displayName, version: fromFile || !preflight.appVersion ? '' : `v${preflight.appVersion}`,
        code: fromFile ? '' : objective === 'dev' ? refs?.current?.name ?? '' : selection.ref.trim(), stage: selection.stage ? stageName(selection.stage) : '', variant: options.variants.length > 0 ? variantName(selection.variant) : '',
        platform: selection.platform, device: deviceLine, status: ['', undefined], ended: false, relation: '' }} testIds={false} /></>}
      <p className="ns-sentence" aria-live="polite" aria-atomic="true" data-testid="summary-text">{sentence}</p>
      <div className="start-bar">
        <button className="primary" ref={startButton} type="button" onClick={press} disabled={!selected || disabled} aria-busy={busy}>
          {starting ? <><LoaderCircle size={16} className="spin" aria-hidden="true" />Iniciando…</>
            : preflight.status === 'CHECKING' && !opensRunning ? <><LoaderCircle size={16} className="spin" aria-hidden="true" />Verificando…</>
            : installRunning ? <><LoaderCircle size={16} className="spin" aria-hidden="true" />Instalando…</>
            : installing ? <><Download size={iconSize.md} aria-hidden="true" />{installMatch.last ? 'Instalar de novo' : 'Instalar no aparelho'}</>
            : opensRunning ? <><ExternalLink size={iconSize.md} aria-hidden="true" />Abrir a sessão em andamento</>
            : <><Play size={iconSize.md} aria-hidden="true" />Iniciar sessão</>}</button>
        {replacesApp && <small className="hint" data-testid="start-effect">Substitui o app que já estiver no aparelho.</small>}
      </div>
    </aside>
    <div className="ns-status">
      {lastInstall && <InstallResult operation={lastInstall} app={fromFile ? installFile.appName : selected?.manifest.displayName ?? 'O app'} waiting={waitingBehind} onOpen={onOpen} />}
      <div className="results" aria-live="polite" aria-atomic="true">
        {preflight.status === 'ERROR' && <p role="alert"><LongText text={preflight.message ?? messageFor('CORE_FAILURE')} /></p>}
        {(preflight.status === 'BLOCKED' || preflight.status === 'INCOMPLETE') && missing > 0 && <p className="summary">{missing === 1 ? 'Falta 1 item' : `Faltam ${missing} itens`}</p>}
        {open.length > 0 && <ul className="checks" aria-label="Verificações">{open.map(rowFor)}</ul>}
        {done.length > 0 && preflight.status !== 'READY' && <details className="ok-checks"><summary>{done.length === 1 ? '1 verificação ok' : `${done.length} verificações ok`}</summary>
          <ul className="checks" aria-label="Verificações ok">{done.map(rowFor)}</ul></details>}
      </div>
      {startMessage && <p role="alert"><LongText text={startMessage} /></p>}
    </div>
    </div>
    </div>
    </>}
  </section>;
}
