import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ScreenBoundary } from './features/screen-boundary';
import { version as appVersion } from '../../package.json';
import './theme';
import '@fontsource-variable/inter';
import type { LucideIcon } from 'lucide-react';
import { iconSize } from './features/icons';
import { RefreshCw } from 'lucide-react';
import { AppWindow, BookOpen, Bot, Monitor, Moon, Smartphone, Settings, Sun, FolderGit2, LoaderCircle, Play, TerminalSquare } from 'lucide-react';
import { NewSession } from './features/new-session/NewSession';
import './styles.css';
import type { PrerequisiteLink, RequirementsFocus } from './features/prerequisites';
import { FreeSpace } from './features/free-space';
import { AccessSettings } from './features/settings/AccessSettings';
import { SigningTeam } from './features/settings/SigningTeam';
import { AgentApproval } from './features/sessions/AgentApproval';
import { Skeleton } from './features/skeleton';
import { reveal } from './features/reveal';
import { listenToTasks } from './features/window-tasks';
import { UpdateBanner, type UpdateStatus, type UpdateStep } from './features/updates/UpdateBanner';
import { errorOf, messageFor, explain } from './runner-error';
import { CheckRow } from './features/check-row';
import { hostIsMac, iosToolIds } from './features/platform-labels';
import { InstallTool, targetFor, type InstallTarget, type Installer, type ToolInstall } from './features/install-tool';
import { Sessions, prefetchSessions } from './features/sessions/Sessions';
import { read as readTheme, save as saveTheme, type Theme } from './theme';

type RunnerEvent = { event?: string; payload?: { id?: string; sessionId?: string; version?: string; status?: string; state?: string; reason?: string; step?: string; receivedBytes?: number; totalBytes?: number; code?: string; installedVersion?: string } };
type UpdateCheck = { current: string; latest: string; notes: string; available: boolean };
const DAY = 24 * 60 * 60 * 1000;
const PREREQUISITES_KEY = 'runner.prerequisites';
const NETWORK_RECHECK_MIN_MS = 20000;
const NETWORK_RECHECK_MAX_MS = 120000;
declare global { interface Window { runner: { pathOf?(file: File): string; invoke(channel: string, payload: object): Promise<unknown>; on(callback: (event: RunnerEvent) => void): () => void } } }
// Loaded on first use: the guides (with their Markdown renderer) and custom flows are not needed to start a session.
const HelpCenter = lazy(() => import('./features/help/HelpCenter').then(module => ({ default: module.HelpCenter })));
const Environments = lazy(() => import('./environments').then(module => ({ default: module.Environments })));
const Mirror = lazy(() => import('./features/mirror/Mirror').then(module => ({ default: module.Mirror })));
const Agents = lazy(() => import('./features/agents/Agents').then(module => ({ default: module.Agents })));
// Warm the chunks once the first screen is idle, so opening them later does not wait on disk.
const warm = () => { void import('./environments'); prefetchSessions(); void import('./features/mirror/Mirror'); void import('./features/agents/Agents'); void import('./features/help/HelpCenter'); };
if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 3000 }); else setTimeout(warm, 1500);
const loading = <Skeleton label="Carregando…" />;

type Prerequisite = { id: string; status: string; message: string; code?: string; action?: string; what?: string; version?: string; prerequisite?: PrerequisiteLink };
/** The last reading of the machine: the first screen shows it at once and the fresh check, run once the screen is idle, replaces it. */
const lastPrerequisites = (): Prerequisite[] => {
  try { const value = JSON.parse(localStorage.getItem(PREREQUISITES_KEY) ?? '[]'); return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.status === 'string' && typeof item.message === 'string') : []; } catch { return []; }
};

function App() {
  const [notice, setNotice] = useState('');
  const [prerequisites, setPrerequisites] = useState<Prerequisite[]>(lastPrerequisites);
  const [pendingReveal, setPendingReveal] = useState<{ anchor: string; field?: string } | null>(null);
  const [usedPlatforms, setUsedPlatforms] = useState<string[]>([]);
  const [toolInstalls, setToolInstalls] = useState<Record<string, ToolInstall>>({});
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [page, setPage] = useState('new');
  const openGuide = (file: string) => { setHelpGuide(current => ({ file, request: (current?.request ?? 0) + 1 })); setPage('help'); };
  const [helpGuide, setHelpGuide] = useState<{ file: string; request: number }>();
  const [opened, setOpened] = useState({ help: false, repos: false, sessions: false, mirror: false });
  // A screen is loaded the first time it is opened, then stays mounted so its state survives navigation.
  useEffect(() => { if (page === 'help' || page === 'repos' || page === 'sessions' || page === 'mirror') setOpened(current => current[page] ? current : { ...current, [page]: true }); }, [page]);
  const [projectsVersion, setProjectsVersion] = useState(0);
  useEffect(() => window.runner.on(message => { if (message.event === 'project.changed' || message.event === 'catalog.changed') setProjectsVersion(version => version + 1); }), []);
  const editingProjects = page === 'repos';
  // Platforms some registered project runs on, as the contract of the version in its folder declares them: the others do not count as pending in the menu.
  // Read again when a project changes and when the projects screen is left (where projects are added, removed and edited), never on plain navigation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `projectsVersion` is the project.changed trigger.
  useEffect(() => {
    if (editingProjects) return;
    let live = true;
    window.runner.invoke('catalog.list', {}).then(async list => {
      const projects = list as { id?: string; manifest?: { platforms?: Record<string, unknown> } }[];
      const detected = projects.flatMap(item => Object.entries(item.manifest?.platforms ?? {}).filter(([, value]) => value).map(([name]) => name));
      const declared = await Promise.all(projects.flatMap(item => typeof item.id === 'string' ? [item.id] : []).map(repositoryId => window.runner.invoke('contract.read', { repositoryId, sourceMode: 'local', platformsOnly: true })
        .then(view => (view as { platforms?: string[] }).platforms ?? [], () => [] as string[])));
      if (live) setUsedPlatforms([...new Set([...detected, ...declared.flat()])]);
    }, () => {});
    return () => { live = false; };
  }, [editingProjects, projectsVersion]);
  // The core fell over too often to be restarted: every screen would fail on its own, so the app says it once and offers the way back.
  const [coreStopped, setCoreStopped] = useState(false);
  useEffect(() => window.runner.on(message => { if (message.event === 'core.stopped') setCoreStopped(true); }), []);
  const [focus, setFocus] = useState<RequirementsFocus | null>(null);
  const [choose, setChoose] = useState<{ id: string; request: number }>();
  const [openItem, setOpenItem] = useState<{ id: string; request: number }>();
  const openRequirements = (next: RequirementsFocus) => {
    setFocus({ ...next });
    setPage('repos');
  };
  // The agent asks for something only a screen here can do: that screen opens and answers.
  useEffect(() => listenToTasks((task, payload) => {
    if (task === 'mirror') setPage('mirror');
    else if (typeof payload.sessionId === 'string') { const id = payload.sessionId; setOpenItem(current => ({ id, request: (current?.request ?? 0) + 1 })); setPage('sessions'); }
  }), []);
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<UpdateStatus>({ phase: 'idle' });
  const [versionCheck, setVersionCheck] = useState<{ text: string; detail?: string }>({ text: 'verificando…' });
  const updateFailed = (error: unknown) => setUpdate(current => ({ ...current, phase: 'error', error: explain(error) }));
  async function checkUpdate() {
    setVersionCheck({ text: 'verificando…' });
    try {
      const found = await window.runner.invoke('update.check', {}) as UpdateCheck;
      setUpdate(current => current.phase !== 'idle' && current.phase !== 'available' ? current : {
        phase: found.available ? 'available' : 'idle', current: found.current, latest: found.latest, notes: found.notes });
      setVersionCheck({ text: found.available ? `nova versão ${found.latest}` : 'mais recente' });
    } catch (error) {
      // No banner: offline or a copy not made by the installer is said here, beside the version.
      const code = errorOf(error).code;
      setVersionCheck({ text: code === 'UPDATE_NOT_INSTALLED' ? 'sem atualização automática' : 'não foi possível verificar', detail: messageFor(code) });
    }
  }
  // Checked on open and once a day while the app stays open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the app opens.
  useEffect(() => { void checkUpdate(); const timer = setInterval(() => { void checkUpdate(); }, DAY); return () => clearInterval(timer); }, []);
  useEffect(() => window.runner.on(message => {
    if (message.event !== 'update.progress' || !message.payload?.step) return;
    const { step, code, installedVersion } = message.payload;
    setUpdate(current => step === 'failed' ? { ...current, phase: 'error', error: messageFor(code ?? 'UPDATE_PREPARE_FAILED') }
      : step === 'applied' ? { ...current, phase: 'applied', current: typeof installedVersion === 'string' ? installedVersion : current.latest }
      : step === 'ready' ? { ...current, phase: 'ready', step: 'ready' } : { ...current, phase: 'preparing', step: step as UpdateStep });
  }), []);
  async function prepareUpdate() {
    if (!update.latest) return;
    setUpdate(current => ({ ...current, phase: 'preparing', step: 'download', error: undefined, wantsApply: true }));
    try { await window.runner.invoke('update.prepare', { version: update.latest }); } catch (error) { updateFailed(error); }
  }
  async function applyUpdate() {
    setUpdate(current => ({ ...current, phase: 'applying' }));
    // Answered at once; the swap's outcome arrives as update.progress and the app restarts into the new version.
    try { await window.runner.invoke('update.apply', {}); }
    catch (error) { updateFailed(error); }
  }
  // The machine is checked once the first screen is painted and idle, never before it: a missing tool shows up in the menu before the first session fails.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the app opens.
  useEffect(() => {
    const run = () => { void check(); };
    if ('requestIdleCallback' in window) { const id = window.requestIdleCallback(run, { timeout: 3000 }); return () => window.cancelIdleCallback(id); }
    const id = setTimeout(run, 1500);
    return () => clearTimeout(id);
  }, []);
  const checkingRef = useRef(false), recheckQueued = useRef(false);
  async function check() {
    // A check asked for while one runs is not lost: it runs once right after.
    if (checkingRef.current) { recheckQueued.current = true; return; }
    checkingRef.current = true;
    setChecking(true);
    setNotice('');
    try {
      const report = await window.runner.invoke('doctor.run', {}) as { prerequisites?: Prerequisite[] };
      setPrerequisites(report.prerequisites ?? []);
      try { localStorage.setItem(PREREQUISITES_KEY, JSON.stringify(report.prerequisites ?? [])); } catch { /* storage unavailable: the next open checks from nothing */ }
    } catch (error) { setNotice(errorOf(error).code); }
    finally { checkingRef.current = false; setChecking(false); if (recheckQueued.current) { recheckQueued.current = false; void check(); } }
  }
  const chainRef = useRef<InstallTarget | null>(null);
  const [chained, setChained] = useState<InstallTarget | null>(null);
// biome-ignore lint/correctness/useExhaustiveDependencies: assina os eventos uma vez; check e installTool só usam refs e atualizações funcionais.
  useEffect(() => window.runner.on(message => {
    const payload = message.payload;
    if (message.event !== 'doctor.install' || !payload?.id || !payload.status || !['node', 'jdk', 'android-sdk', 'android-cmdline-tools', 'android-emulator', 'cocoapods', 'ios-simulator-runtime', 'git'].includes(payload.id)) return;
    const { id, status, step, code } = payload as { id: string; status: string; step?: string; code?: string; percent?: number };
    const percent = (payload as { percent?: number }).percent ?? (step === 'download' && payload.totalBytes && payload.receivedBytes !== undefined ? Math.min(100, Math.floor(payload.receivedBytes / payload.totalBytes * 100)) : undefined);
    setToolInstalls(current => current[id]?.status === 'cancelling' && status === 'started' ? current : { ...current, [id]: { status, step, percent, receivedBytes: step === 'download' ? undefined : payload.receivedBytes, totalBytes: step === 'download' ? undefined : payload.totalBytes, message: status === 'failed' ? messageFor(code ?? 'TOOLCHAIN_INSTALL_FAILED') : undefined } });
    const next = chainRef.current;
    if (next && next.before?.id === id && status !== 'started') { chainRef.current = null; setChained(null); if (status === 'installed') { void installTool(next); return; } }
    if (status === 'installed') void check();
  }), []);
  const recheck = () => { setToolInstalls(current => Object.fromEntries(Object.entries(current).filter(([, state]) => state.status !== 'waiting'))); void check(); };
  // The person comes back from Apple's installer: look again without being asked.
// biome-ignore lint/correctness/useExhaustiveDependencies: reassina quando toolInstalls muda; recheck não lê estado.
  useEffect(() => {
    const back = () => { if (Object.values(toolInstalls).some(state => state.status === 'waiting')) recheck(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [toolInstalls]);
  // Network states change outside the app (VPN, proxy, Wi-Fi): while one is pending, look again when the window returns or the network comes back,
  // and on a clock that waits longer each time nothing changed (20 s, up to 2 min) and stops while the window is hidden (it resumes when the window shows again), so a fixed one clears itself without a check running all day.
  // The reading starts tools on the machine, so it never runs more often than this.
  const networkPending = prerequisites.some(item => ['project-network', 'proxy', 'corporate-ca'].includes(item.id.toLowerCase()) && item.status !== 'ok');
// biome-ignore lint/correctness/useExhaustiveDependencies: check usa refs para não sobrepor verificações.
  useEffect(() => {
    if (!networkPending) return;
    let delay = NETWORK_RECHECK_MIN_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => { timer = setTimeout(() => { if (document.hidden) return; void check(); delay = Math.min(delay * 2, NETWORK_RECHECK_MAX_MS); wait(); }, delay); };
    const back = () => { if (document.hidden) return; clearTimeout(timer); delay = NETWORK_RECHECK_MIN_MS; void check(); wait(); };
    wait();
    window.addEventListener('focus', back);
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(timer); window.removeEventListener('focus', back); window.removeEventListener('online', back); document.removeEventListener('visibilitychange', back); };
  }, [networkPending]);
  // Ajustes shows what the machine is now: look on entering the screen and, while something is pending, again when the window regains focus or the network comes back.
  // With everything ready nothing runs on its own: the reading starts tools on the machine.
  // Same rule as the menu's count: a lasting warning (a firewall on) does not keep the machine busy; with no report yet, the reading is still owed.
  const anyPending = prerequisites.length === 0 || prerequisites.some(item => item.status !== 'ok' && item.status !== 'warn' && item.id.toLowerCase() !== 'browser');
// biome-ignore lint/correctness/useExhaustiveDependencies: check usa refs para não sobrepor verificações.
  useEffect(() => { if (page === 'doctor') void check(); }, [page]);
// biome-ignore lint/correctness/useExhaustiveDependencies: check usa refs para não sobrepor verificações.
  useEffect(() => {
    if (page !== 'doctor' || !anyPending) return;
    const back = () => { void check(); };
    window.addEventListener('focus', back);
    window.addEventListener('online', back);
    return () => { window.removeEventListener('focus', back); window.removeEventListener('online', back); };
  }, [page, anyPending]);
  async function installTool(target: InstallTarget) {
    setToolInstalls(current => ({ ...current, [target.id]: { status: 'started' } }));
    try { await window.runner.invoke('doctor.install', target.payload); }
    catch (error) { setToolInstalls(current => ({ ...current, [target.id]: { status: 'failed', message: explain(error) } })); }
  }
  async function cancelTool(target: InstallTarget) {
    const terminal = ['cancelled', 'failed', 'installed', 'waiting'];
    setToolInstalls(current => terminal.includes(current[target.id]?.status ?? '') ? current : { ...current, [target.id]: { ...current[target.id], status: 'cancelling' } });
    try { await window.runner.invoke('doctor.install', { ...target.payload, action: 'cancel' }); }
    catch (error) { setToolInstalls(current => ({ ...current, [target.id]: { status: 'failed', message: explain(error) } })); }
  }
  const installer: Installer = {
    blocked: checking,
    state: target => {
      if (!target.before) return toolInstalls[target.id];
      const java = toolInstalls[target.before.id];
      if (chained?.id === target.id) return java && { ...java, stage: 'Etapa 1 de 2, Java' };
      return toolInstalls[target.id] ?? (java && ['failed', 'cancelled'].includes(java.status) ? java : undefined);
    },
    start: target => {
      if (target.before) { chainRef.current = target; setChained(target); void installTool(target.before); }
      else void installTool(target);
    },
    cancel: target => {
      if (chainRef.current && target.before) { chainRef.current = null; setChained(null); void cancelTool(target.before); }
      else void cancelTool(target);
    },
  };
  const toolNames: Record<string, string> = { git: 'Git', node: 'Node.js', npm: 'npm', android: 'Android SDK', sdk: 'Android SDK', adb: 'Conexão com o aparelho Android', emulator: 'Emulador Android', xcode: 'Xcode', cocoapods: 'CocoaPods', simctl: 'Simulador do iPhone', registry: 'Download das dependências (npm)', disk: 'Espaço em disco', java: 'Java', jdk: 'Java', acceleration: 'Aceleração do emulador', unzip: 'unzip' };
  const nameOf = (item: typeof prerequisites[number]) => toolNames[item.id.toLowerCase()] ?? item.prerequisite?.title ?? item.id;
  // Web is required to run anything; Android and iPhone only matter for the platforms the person uses.
  const toolGroups = [
    { id: 'web', title: 'Para rodar no navegador', ids: ['git', 'node', 'npm', 'registry', 'disk'] },
    { id: 'android', title: 'Para rodar no Android', ids: ['java', 'jdk', 'android', 'sdk', 'adb', 'emulator', 'acceleration', 'unzip'] },
    { id: 'ios', title: 'Para rodar no iPhone', ids: [...iosToolIds] },
  ];
  // The CLI-only browser probe is not something the person can act on in the app. Two ids for the same tool show once, the one that needs attention first.
  const shown = [...new Map(prerequisites.filter(item => item.id.toLowerCase() !== 'browser' && (hostIsMac || !iosToolIds.has(item.id.toLowerCase())))
    .sort((a, b) => Number(b.status === 'ok') - Number(a.status === 'ok')).map(item => [nameOf(item), item])).values()];
  const known = new Set(toolGroups.flatMap(group => group.ids));
  const groupedPrerequisites = [...toolGroups, { id: 'other', title: 'Rede e segurança', ids: [] as string[] }].map(group => ({
    ...group, items: shown.filter(item => group.id === 'other' ? !known.has(item.id.toLowerCase()) : group.ids.includes(item.id.toLowerCase()))
      .sort((a, b) => Number(a.status === 'ok') - Number(b.status === 'ok') || group.ids.indexOf(a.id.toLowerCase()) - group.ids.indexOf(b.id.toLowerCase())) })).filter(group => group.items.length > 0);
  const completed = shown.filter(item => item.status === 'ok');
  // The menu badge counts what stops a session: the web tools and the platforms some project runs on.
  const blocking = groupedPrerequisites.filter(group => group.id === 'web' || group.id === 'other' || usedPlatforms.includes(group.id))
    .flatMap(group => group.items).filter(item => item.status !== 'ok' && item.status !== 'warn').length;
  // A pending item opens the section that fixes it, scrolls to the field and focuses it. Runs once the page is visible.
  useEffect(() => { if (pendingReveal && page === 'doctor') { reveal(pendingReveal.anchor, pendingReveal.field); setPendingReveal(null); } }, [pendingReveal, page]);
  const directAction = (item: typeof prerequisites[number]) => {
    const id = item.id.toLowerCase();
    if (id === 'registry') return <button type="button" onClick={() => setPendingReveal({ anchor: 'registry-title', field: 'registry-token' })}>Informar token</button>;
    if (id === 'corporate-ca') return <button type="button" onClick={() => { void check(); }}>Verificar de novo</button>;
    if (id === 'disk') return <button type="button" onClick={() => setPendingReveal({ anchor: 'free-space-title', field: 'free-space-run' })}>Liberar espaço</button>;
    if (item.code === 'JAVA_SLOW') return <button type="button" onClick={() => { void check(); }}>Verificar de novo</button>;
    const tool = targetFor(item.prerequisite?.installId, item.version, prerequisites.some(entry => entry.id.toLowerCase() === 'jdk' && entry.status !== 'ok' && entry.code !== 'JAVA_SLOW'));
    if (tool) return <InstallTool target={tool} installer={installer} />;
    return item.prerequisite?.url ? <a className="button" href={item.prerequisite.url} target="_blank" rel="noreferrer">{id === 'firewall' || id === 'project-network' ? 'Ver instruções' : 'Ver como instalar'}</a> : null;
  };
  const stateLabel = (item: typeof prerequisites[number]) => item.status === 'ok' ? 'Pronto' : item.status === 'warn' ? 'Atenção' : 'Falta';
  const renderPrerequisite = (item: typeof prerequisites[number]) => {
    const status = item.status === 'ok' ? 'ok' : item.status === 'warn' ? 'warn' : 'blocked';
    const action = item.status !== 'ok' ? directAction(item) : null;
    return <CheckRow key={item.id} state={status} label={stateLabel(item)} title={nameOf(item)} action={action}>
      {item.what && <span>{item.what}</span>}
      {item.status !== 'ok' && <><span>{item.message}</span>{!action && item.action && item.action !== item.message && <span>{item.action}</span>}</>}
    </CheckRow>;
  };
  const iconOf = { new: Play, sessions: TerminalSquare, mirror: Smartphone, repos: FolderGit2, agents: Bot, doctor: Settings, help: BookOpen };
  const pages = [
    { id: 'new', icon: Play, label: 'Nova sessão' },
    { id: 'sessions', icon: TerminalSquare, label: 'Sessões' },
    { id: 'mirror', icon: Smartphone, label: 'Espelhamento' },
    { id: 'repos', icon: FolderGit2, label: 'Projetos' },
    { id: 'agents', icon: Bot, label: 'Agentes' },
    { id: 'doctor', icon: Settings, label: 'Ajustes', badge: blocking },
    { id: 'help', icon: BookOpen, label: 'Ajuda' },
  ];
  return <div className="app">
    <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
    <aside className="side"><div className="side-inner">
      <div className="brand"><span className="brand-icon" aria-hidden="true"><AppWindow size={20} /></span><div><b>Mobile Runner</b><small>Rodar e testar apps</small></div></div>
      <nav aria-label="Navegação principal">{pages.map(item => <button key={item.id} type="button"
        aria-current={page === item.id ? 'page' : undefined} onClick={() => setPage(item.id)}>
        <item.icon aria-hidden="true" size={18} />{item.label}
        {'badge' in item && item.badge ? <span className="nav-badge">{item.badge}<span className="sr-only"> pendente(s)</span></span> : null}</button>)}</nav>
      <fieldset className="theme-switch" aria-label="Tema">
        {([['dark', 'Tema escuro', Moon], ['light', 'Tema claro', Sun], ['auto', 'Tema automático (segue o sistema)', Monitor]] as const).map(([value, label, Icon]) =>
          <button key={value} type="button" className="ghost" aria-pressed={theme === value} aria-label={label} title={label} onClick={() => { saveTheme(value); setTheme(value); }}><Icon size={16} aria-hidden="true" /></button>)}
      </fieldset>
      <p className="local-note" title={versionCheck.detail}>Versão {appVersion} · {versionCheck.text}
        {versionCheck.text !== 'verificando…' && <button type="button" className="link" onClick={() => { void checkUpdate(); }}>Verificar</button>}</p>
    </div></aside>
    <main id="main-content" tabIndex={-1}>
      {coreStopped && <div className="notice" role="alert" data-tone="warn" data-testid="core-stopped"><span>O Runner parou de responder e as sessões foram encerradas.</span><button type="button" onClick={() => { void window.runner.invoke('app.relaunch', {}); }}>Reabrir o Runner</button></div>}
      <UpdateBanner status={update} onPrepare={() => { void prepareUpdate(); }} onApply={() => { void applyUpdate(); }} onDismiss={() => setUpdate({ phase: 'idle' })} />
      <div className="page" hidden={page !== 'doctor'}>
        <PageTitle icon={iconOf.doctor}>Ajustes</PageTitle>
        <p className="page-description">Ferramentas, download das dependências e espaço em disco deste computador.</p>
        <section aria-label="Ajustes">
          <div className="section-head"><p className="hint" aria-live="polite">{shown.length > 0 ? `${completed.length} de ${shown.length} prontos` : checking ? 'Verificando…' : ''}</p>
            <button type="button" onClick={check} disabled={checking} aria-busy={checking}>
              {checking ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}{checking ? 'Verificando…' : 'Verificar de novo'}</button></div>
          {groupedPrerequisites.map(group => <div className="check-group" key={group.id}>
            <h2>{group.title}</h2>
            <ul className="checks">{group.items.map(renderPrerequisite)}</ul></div>)}
          {notice === 'CORE_TIMEOUT' ? <p role="status" className="notice" data-tone="warn">{messageFor(notice)}</p> : notice && <p role="alert">{messageFor(notice)}</p>}
          <div className="disclosure-group">
            <AccessSettings prerequisites={prerequisites} onChanged={() => { void check(); }} />
            <SigningTeam />
            <FreeSpace needsAttention={prerequisites.some(item => item.id === 'disk' && item.status !== 'ok')} active={page === 'doctor'} onOpenSessions={() => setPage('sessions')} />
          </div>
        </section>
      </div>
      <div className="page" hidden={page !== 'repos'}><PageTitle icon={iconOf.repos}>Projetos</PageTitle><p className="page-description">Adicione projetos e edite o arquivo de configuração de cada um.</p>{opened.repos && <ScreenBoundary><Suspense fallback={loading}><Environments focus={focus} installer={installer} onNewSession={id => { setChoose(current => ({ id, request: (current?.request ?? 0) + 1 })); setPage('new'); }} onOpenSettings={() => setPage('doctor')} onOpenGuide={openGuide} /></Suspense></ScreenBoundary>}</div>
      <div className="page" hidden={page !== 'new'}><PageTitle icon={iconOf.new}>Nova sessão</PageTitle><p className="page-description">Escolha o projeto e onde rodar.</p><ScreenBoundary><NewSession installer={installer} active={page === 'new'} choose={choose} onStarted={() => setPage('sessions')} onOpen={id => { setOpenItem(current => ({ id, request: (current?.request ?? 0) + 1 })); setPage('sessions'); }} onPrerequisites={() => setPage('doctor')} onOpenGuide={openGuide} onRequirements={openRequirements} /></ScreenBoundary></div>
      <div className="page" hidden={page !== 'sessions'}><PageTitle icon={iconOf.sessions}>Sessões</PageTitle><p className="page-description">Acompanhe execuções, abra resultados e consulte os logs de cada sessão.</p>{opened.sessions && <ScreenBoundary><Sessions active={page === 'sessions'} open={openItem} onNewSession={() => setPage('new')} onConfigureRepositories={() => setPage('repos')} /></ScreenBoundary>}</div>
      <div className="page" hidden={page !== 'mirror'}>{opened.mirror && <ScreenBoundary><Suspense fallback={loading}><Mirror title={<PageTitle icon={iconOf.mirror}>Espelhamento</PageTitle>} active={page === 'mirror'} onOpenGuide={openGuide} /></Suspense></ScreenBoundary>}</div>
      <div className="page" hidden={page !== 'agents'}><PageTitle icon={iconOf.agents}>Agentes</PageTitle><p className="page-description">Ligue o Claude Code ao Mobile Runner para ele rodar, ver e mexer nos seus apps por você. Deixe o Runner aberto enquanto o agente trabalha.</p>{page === 'agents' && <ScreenBoundary><Suspense fallback={loading}><Agents /></Suspense></ScreenBoundary>}</div>
      <div className="page" hidden={page !== 'help'}><PageTitle icon={iconOf.help}>Ajuda</PageTitle><p className="page-description">Guias para configurar projetos, rodar aplicativos e acompanhar seus aparelhos.</p>{opened.help && <ScreenBoundary><Suspense fallback={loading}><HelpCenter onNavigate={setPage} open={helpGuide} /></Suspense></ScreenBoundary>}</div>
    </main>
    <AgentApproval />
  </div>;
}
function PageTitle({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return <h1><Icon size={iconSize.lg} aria-hidden="true" />{children}</h1>;
}
createRoot(document.getElementById('root')!).render(<App />);
