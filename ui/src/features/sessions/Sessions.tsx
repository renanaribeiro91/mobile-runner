import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { SessionLogs } from './SessionLogs';
import { ShareButton, ShareDetails, forgetShare, isSharing } from './ShareSession';
import { Skeleton } from '../skeleton';
import { formatDuration } from './elapsed';
import { ConfirmDialog } from '../confirm';
import { SelectionBar } from './SelectionBar';
import { installCodeParts, kindLabel, sessionCodeParts } from '../../../../src/domain/version-label.mjs';
import { DeviceScreen, type DeviceControls } from './DeviceScreen';
import { LinkedProjects, type LinkView } from './LinkedProjects';
import { ControlStatus } from './ControlStatus';
import { DeviceLostNotice } from './DeviceLostNotice';
import { PageStoppedNotice } from './PageStoppedNotice';
import { EnvironmentPanel, forgetEnvironment } from './EnvironmentPanel';
import { NavigationBar } from './NavigationBar';
import { Inspector } from './Inspector';
import { PerformancePanel } from './PerformancePanel';
import { History, Copy, ExternalLink, FolderOpen, Gauge, Play, Plus, Power, SlidersHorizontal, SquareMousePointer, RefreshCw, RotateCcw, ScrollText, Square, Terminal } from 'lucide-react';
import { PlatformIcon, iconSize } from '../icons';
import { SessionNotice } from './SessionNotice';
import { MoreMenu } from '../projects/more-menu';
import { messageFor, explain } from '../../runner-error';
import { PollHealthSlot, pollStalledText, usePollHealth } from './use-poll-health';
import { stageLabel, type StageMap } from '../stages';
import { statusOf, terminalStates } from './status';
import { isUncertain } from '../../../../src/domain/session-states.mjs';
import { InstallWorkspace } from './InstallWorkspace';
import { ALL, KindTag, SpaceBar } from './SpaceBar';
import { StopAlso, stopLabel } from './StopAlso';
import { SessionFacts, platformName, spoken, type RowView } from './SessionFacts';
import { installStatus, isActive, reloadInstalls, removeInstalls, useInstalls, type InstallOperation } from '../installs';
import { watchLogs } from './watch-logs';
import './sessions.css';

type Session = {
  id: string;
  state: string;
  repositoryId?: string;
  stage?: string;
  stageName?: string;
  platform?: string;
  variant?: string;
  createdAt?: string;
  updatedAt?: string;
  reason?: string;
  reasonDetail?: string;
  commitSha?: string;
  appVersion?: string;
  sourceMode?: 'local' | 'ref';
  ref?: string;
  commit?: { branch?: string; author?: string; message?: string };
  readiness?: string;
  appReady?: string;
  appInspector?: string;
  appStatus?: string;
  appWarnings?: number;
  port?: number;
  serverUrl?: string;
  remoteUrl?: string;
  device?: string;
  deviceOs?: string;
  deviceProfile?: string;
  liveReload?: { state: 'CONFIGURED' | 'ACTIVE' | 'UNAVAILABLE' | 'FAILED'; code?: string; action?: 'restart' };
  deviceRequests?: number;
  deviceLastRequestAt?: number;
  screen?: 'interactive';
  emulator?: boolean;
  simulator?: boolean;
  artifact?: { name: string; kind: string; sha256: string; bytes: number; appId: string | null; signature: string };
  links?: { repositoryId: string; sessionId: string; startedHere: boolean; state: string; source?: 'local' | 'published'; fallbackReason?: 'stopped' | 'stopped-by-you' | 'failed'; sourceMode?: string; ref?: string }[];
  usedBy?: { id: string; repositoryId: string }[];
  unused?: boolean;
};

function readiness(session: Session) {
  if (session.state === 'APP_READY') return session.platform === 'web' ? 'Pronto no navegador' : 'Tela carregada';
  if (session.state === 'RUNNING') {
    if (session.platform !== 'web' && session.readiness === 'ARTIFACT_READY') return 'App gerado — instale ou abra num aparelho';
    if (session.platform !== 'web' && session.readiness === 'APP_LAUNCHED') return `Aberto no ${session.device || 'aparelho'}`;
    if (session.platform === 'web' && ['HTTP_READY', 'REMOTE_HTTP_READY'].includes(session.readiness ?? '') && session.appReady !== 'FAILED') return 'Abrindo a tela…';
  }
  return '';
}
function failureOf(session: Session) {
  if (!isUncertain(session) && session.state !== 'FAILED' && session.state !== 'BLOCKED') return '';
  return `${messageFor(session.reason ?? 'CORE_FAILURE')}${session.reasonDetail ? ` Causa: ${session.reasonDetail}` : ''}`;
}
const megabytes = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

function validArtifact(artifact: Session['artifact']) {
  return artifact === undefined || (typeof artifact === 'object' && /^[^/\\\0]{1,200}$/.test(artifact.name) &&
    ['apk', 'aab', 'app', 'ipa'].includes(artifact.kind) && /^[a-f0-9]{64}$/.test(artifact.sha256) && Number.isSafeInteger(artifact.bytes));
}

const sessionIdPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const stateLabels: Record<string, string> = {
  DRAFT: 'Rascunho', CHECKING: 'Verificando', BLOCKED: 'Bloqueada', READY: 'Pronta',
  CREATED: 'Criada', STAGING: 'Preparando', STARTING: 'Iniciando',
  RUNNING: 'Em execução', APP_READY: 'App pronto', STOPPING: 'Parando', STOP_FAILED: 'Não parou',
  SUCCEEDED:'Concluída', STOPPED: 'Parada', FAILED: 'Falhou', NOT_RUN: 'Não executada',
};

let prefetched: Promise<unknown> | null = null;
/** Reads the session list once the app is idle, so opening Sessões does not wait on the core. */
export function prefetchSessions() { prefetched ??= window.runner.invoke('session.list', {}).catch(() => null); }

function isSession(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false;
  const item = value as Session;
  return sessionIdPattern.test(item.id) && typeof item.state === 'string' &&
    Object.hasOwn(stateLabels, item.state) &&
    ['repositoryId', 'stage', 'stageName', 'platform', 'variant', 'createdAt', 'reason', 'commitSha', 'sourceMode', 'ref', 'readiness', 'appReady', 'appStatus', 'serverUrl', 'remoteUrl', 'device'].every(key => {
      const field = item[key as keyof Session];
      return field === undefined || typeof field === 'string';
    }) && (item.port === undefined || Number.isInteger(item.port)) &&
    (item.appWarnings === undefined || Number.isInteger(item.appWarnings)) &&
    [item.serverUrl, item.remoteUrl].every(url => url === undefined || /^http:\/\/(127\.0\.0\.1|localhost):\d+(\/|$)/.test(url)) &&
    (item.commit === undefined || (typeof item.commit === 'object' && item.commit !== null && Object.values(item.commit).every(value => typeof value === 'string'))) &&
    validArtifact(item.artifact) && (item.screen === undefined || item.screen === 'interactive') &&
    (item.emulator === undefined || typeof item.emulator === 'boolean');
}

export function Sessions({ onNewSession, onConfigureRepositories, active = false, open }: { onNewSession?: () => void; onConfigureRepositories?: () => void; active?: boolean; open?: { id: string; request: number } } = {}) {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyShown, setHistoryShown] = useState(HISTORY_PAGE);
  const [errorsRequest, setErrorsRequest] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const { stalled: listStalled, failed, succeeded } = usePollHealth();
  const [stalledPolls, setStalledPolls] = useState<ReadonlySet<string>>(new Set());
  const reportPoll = useCallback((key: string, value: boolean) => setStalledPolls(current => current.has(key) === value ? current : value ? new Set(current).add(key) : new Set([...current].filter(item => item !== key))), []);
  const stalled = listStalled || stalledPolls.size > 0;
  const [stoppingIds, setStoppingIds] = useState<ReadonlySet<string>>(new Set());
  // A warning belongs to what it was about: it shows while that session is in the state it failed in, and goes when the state changes.
  const [stopFailure, setStopFailure] = useState<{ id: string; state: string; text: string } | null>(null);
  const [artifactFailure, setArtifactFailure] = useState<{ id: string; text: string } | null>(null);
  const [revealingId, setRevealingId] = useState('');
  const [rerunningId, setRerunningId] = useState('');
  const [rerunNote, setRerunNote] = useState<{ id: string; text: string; existing?: boolean } | null>(null);
  const mounted = useRef(false);
  const request = useRef(0);
  const catalogRequest = useRef(0);
  const known = useRef<Set<string> | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [stagesById, setStagesById] = useState<Record<string, StageMap>>({});
  const [catalogState, setCatalogState] = useState<'loading' | 'empty' | 'ready' | 'error'>('loading');
  const installs = useInstalls();
  const installIds = useRef<Set<string>>(new Set());
  installIds.current = new Set(installs.operations.map(operation => operation.id));
  // Another screen asks for one item to be open (a session already in progress, or the install it just started): it stays selected until the lists reach it,
  // and neither the first load nor a list that does not have it yet moves the selection. Choosing another item ends the request.
  const requested = useRef('');
  useEffect(() => { if (open) { requested.current = open.id; setSelectedId(open.id); setShowAll(false); } }, [open]);

  const refreshCatalog = useCallback(async () => {
    const current = ++catalogRequest.current;
    setCatalogState('loading');
    try {
      const items = await window.runner.invoke('catalog.list', {});
      if (!Array.isArray(items) || !items.every(item => item && typeof item === 'object' && typeof item.id === 'string')) throw new Error('Invalid catalog');
      if (!mounted.current || current !== catalogRequest.current) return;
      setNames(Object.fromEntries(items.flatMap(item => {
        const entry = item as { id?: unknown; manifest?: { displayName?: unknown } } | null;
        return typeof entry?.id === 'string' && typeof entry.manifest?.displayName === 'string' ? [[entry.id, entry.manifest.displayName]] : [];
      })));
      setStagesById(Object.fromEntries(items.flatMap(item => {
        const entry = item as { id: string; manifest?: { stages?: StageMap } };
        return entry.manifest?.stages ? [[entry.id, entry.manifest.stages]] : [];
      })));
      setCatalogState(items.length ? 'ready' : 'empty');
    } catch {
      if (mounted.current && current === catalogRequest.current) setCatalogState('error');
    }
  }, []);

  const refresh = useCallback(async (source?: Promise<unknown>) => {
    const current = ++request.current;
    try {
      const result = await (source ?? window.runner.invoke('session.list', {}));
      if (!Array.isArray(result)) throw new Error('Invalid session list');
      if (!mounted.current || current !== request.current) return;
      const items = result.filter(isSession).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
      setSessions(prior => { if (unchanged(prior, items)) return prior; const kept = new Set(items.map(item => item.id)); for (const old of prior) if (!kept.has(old.id)) { forgetEnvironment(old.id); forgetShare(old.id); } return items; });
      // A session that just appeared is the one the user started: show it. On first load, prefer a live one.
      const fresh = known.current ? items.find(item => !known.current?.has(item.id)) : items.find(item => !terminalStates.has(item.state));
      known.current = new Set(items.map(item => item.id));
      const wanted = requested.current;
      if (wanted && (items.some(item => item.id === wanted) || installIds.current.has(wanted))) requested.current = '';
      setSelectedId(selected => wanted || (fresh?.id ?? (items.some(item => item.id === selected) || installIds.current.has(selected) ? selected : items[0]?.id ?? '')));
      succeeded();
    } catch {
      if (mounted.current && current === request.current) failed(!known.current);
    } finally {
      if (mounted.current && current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const visibilityChanged = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => { mounted.current = false; ++request.current; ++catalogRequest.current; document.removeEventListener('visibilitychange', visibilityChanged); };
  }, []);

  useEffect(() => {
    if (!active || !visible) return;
    // The list read at startup shows at once; the live read right after keeps it true.
    const warm = prefetched; prefetched = null;
    void (warm ? warm.then(found => found ? refresh(Promise.resolve(found)) : undefined).then(() => refresh()) : refresh());
    void refreshCatalog();
    // The events below keep the list current; this slow clock only covers one that never arrived, and rests while the window is hidden.
    const timer = setInterval(() => { if (!document.hidden) { void refresh(); void reloadInstalls(); } }, 30000);
    // A burst of session events (a build logging) reads the list once, not once per event.
    let pending: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = window.runner.on(message => {
      if (message.event === 'session.changed' && pending === undefined) pending = setTimeout(() => { pending = undefined; void refresh(); }, 1000);
      else if (message.event === 'catalog.changed') void refreshCatalog();
    });
    return () => { ++request.current; ++catalogRequest.current; clearInterval(timer); clearTimeout(pending); unsubscribe(); };
  }, [active, visible, refresh, refreshCatalog]);

  const [confirmStop, setConfirmStop] = useState<{ id: string; label: string; recording: boolean; shared: boolean } | null>(null);
  const [alsoStop, setAlsoStop] = useState<ReadonlySet<string>>(new Set());
  const [alsoHosts, setAlsoHosts] = useState<ReadonlySet<string>>(new Set());
  const [relinking, setRelinking] = useState<ReadonlySet<string>>(new Set());
  const [confirmSwitch, setConfirmSwitch] = useState<{ sessionId: string; repositoryId: string; label: string; source: 'local' | 'published' } | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [kept, setKept] = useState<{ id: string; reason: 'LIVE' | 'UNCERTAIN' }[]>([]);
  const [removeFailure, setRemoveFailure] = useState('');
  const [verifying, setVerifying] = useState(false);
  const clearNotes = useCallback(() => { setStopFailure(null); setArtifactFailure(null); setRerunNote(null); setKept([]); setRemoveFailure(''); }, []);
  // Leaving the screen ends what it was telling.
  useEffect(() => { if (!active) clearNotes(); }, [active, clearNotes]);
  async function remove(ids: string[]) {
    setRemoving(true);
    clearNotes();
    const installIdsChosen = ids.filter(id => installIds.current.has(id)), sessionIds = ids.filter(id => !installIds.current.has(id));
    try {
      if (installIdsChosen.length) await removeInstalls(installIdsChosen);
      const result = sessionIds.length ? await window.runner.invoke('session.remove', { sessionIds }) as { kept: { id: string; reason: 'LIVE' | 'UNCERTAIN' }[] } : { kept: [] };
      if (mounted.current) { setKept(result.kept); setChecked(new Set()); }
      await refresh();
    } catch (error) {
      if (mounted.current) setRemoveFailure(explain(error));
    } finally {
      if (mounted.current) setRemoving(false);
    }
  }
  async function verify(ids: string[]) {
    setVerifying(true);
    try { await Promise.all(ids.map(sessionId => window.runner.invoke('session.verify', { sessionId }))); }
    catch (error) { if (mounted.current) setRemoveFailure(explain(error)); }
    finally { if (mounted.current) { setKept([]); setVerifying(false); } }
    await refresh();
  }
  // One switch per link at a time: the second click on the same link is ignored while the server restarts.
  async function relink(sessionId: string, repositoryId: string, source: 'local' | 'published' = 'local', reason?: 'stopped-by-you') {
    const key = `${sessionId}|${repositoryId}`;
    if (relinking.has(key)) return false;
    setStopFailure(null); setRelinking(current => new Set(current).add(key));
    try { await window.runner.invoke('session.relink', { sessionId, repositoryId, source, ...(reason ? { reason } : {}) }); await refresh(); return true; }
    catch (error) { if (mounted.current) setStopFailure({ id: sessionId, state: sessions.find(item => item.id === sessionId)?.state ?? '', text: explain(error) }); return false; }
    finally { if (mounted.current) setRelinking(current => { const next = new Set(current); next.delete(key); return next; }); }
  }
  // The apps of a project that is about to stop, except the ones stopping too, move to its published address first (the person stopped it knowing it).
  async function publishUsers(providerId: string, except: string[]) {
    const staying = (sessions.find(item => item.id === providerId)?.usedBy ?? []).filter(user => !except.includes(user.id)).flatMap(user => {
      const host = sessions.find(item => item.id === user.id);
      const link = host?.links?.find(item => item.sessionId === providerId);
      return host && link && ['RUNNING', 'APP_READY'].includes(host.state) ? [{ sessionId: user.id, repositoryId: link.repositoryId }] : [];
    });
    return (await Promise.all(staying.map(host => relink(host.sessionId, host.repositoryId, 'published', 'stopped-by-you')))).every(Boolean);
  }
  // One confirmation for both directions: the apps that use the session and the projects it uses, each stopped only when chosen.
  async function stopChosen(target: string, links: { sessionId: string; others: string[] }[], hosts: string[]) {
    const exclusive = links.filter(link => alsoStop.has(link.sessionId) && !link.others.length).map(link => link.sessionId);
    const shared = links.filter(link => alsoStop.has(link.sessionId) && link.others.length).map(link => link.sessionId);
    for (const provider of shared) if (!await publishUsers(provider, [target])) return;
    if (!await publishUsers(target, hosts)) return;
    await Promise.all(hosts.map(id => stop(id)));
    await stop(target, exclusive);
    for (const provider of shared) await stop(provider);
  }
  async function stop(sessionId: string, also: string[] = []) {
    if (stoppingIds.has(sessionId)) return;
    setStopFailure(null);
    setStoppingIds(current => new Set(current).add(sessionId));
    try {
      await window.runner.invoke('session.stop', { sessionId, ...(also.length ? { alsoStop: also } : {}) });
      await refresh();
    } catch (error) {
      if (mounted.current) setStopFailure({ id: sessionId, state: sessions.find(item => item.id === sessionId)?.state ?? '', text: explain(error) });
    } finally {
      if (mounted.current) setStoppingIds(current => new Set([...current].filter(id => id !== sessionId)));
    }
  }

  async function rerun(sessionId: string) {
    if (rerunningId) return;
    setRerunningId(sessionId); setRerunNote({ id: sessionId, text: 'Verificando as mesmas escolhas…' });
    try {
      const result = await window.runner.invoke('session.rerun', { sessionId }) as { started: { id: string; existing?: boolean } | null; blockers?: string[] };
      // An identical session was already running: the answer is that one, and the screen says it opened it.
      if (result.started?.existing) { setSelectedId(result.started.id); setShowAll(false); setRerunNote({ id: result.started.id, existing: true, text: 'Já havia uma sessão igual em andamento: abri ela em vez de começar outra.' }); await refresh(); }
      else if (result.started) { setRerunNote(null); await refresh(); }
      else setRerunNote({ id: sessionId, text: (result.blockers ?? []).join(' ') || 'A verificação não terminou. Abra Nova sessão com as mesmas escolhas para ver o que falta.' });
    } catch (error) {
      setRerunNote({ id: sessionId, text: explain(error) });
    }
    finally { if (mounted.current) setRerunningId(''); }
  }

  async function revealArtifact(sessionId: string) {
    if (revealingId) return;
    setArtifactFailure(null);
    setRevealingId(sessionId);
    try { await window.runner.invoke('artifact.reveal', { sessionId }); }
    catch (error) { if (mounted.current) setArtifactFailure({ id: sessionId, text: explain(error) }); }
    finally { if (mounted.current) setRevealingId(''); }
  }

  const selected = sessions.find(session => session.id === selectedId);
  const stateOf = (id: string) => sessions.find(session => session.id === id)?.state;
  const stopError = stopFailure && stateOf(stopFailure.id) === stopFailure.state ? stopFailure.text : '';
  const artifactError = artifactFailure && selectedId === artifactFailure.id ? artifactFailure.text : '';
  const rerunMessage = rerunNote && selectedId === rerunNote.id && (rerunNote.existing || terminalStates.has(stateOf(rerunNote.id) ?? '')) ? rerunNote.text : '';
  const keptNow = kept.filter(item => stateOf(item.id) !== undefined);
  const keptLive = keptNow.filter(item => item.reason === 'LIVE'), keptUncertain = keptNow.filter(item => item.reason === 'UNCERTAIN');
  const nameOf = (session: Session) => (session.repositoryId && names[session.repositoryId]?.trim()) || 'Projeto';
  const projectName = (repositoryId: string) => names[repositoryId]?.trim() || 'Projeto';
  // The providers a session links, with who else still uses each: only a provider nobody else uses is offered to stop along.
  const usersOf = useMemo(() => {
    const users = new Map<string, Session[]>();
    for (const other of sessions) if (!terminalStates.has(other.state)) for (const item of other.links ?? []) users.set(item.sessionId, [...(users.get(item.sessionId) ?? []), other]);
    return users;
  }, [sessions]);
  const linksOf = (session: Session) => (session.links ?? []).map(link => ({ ...link, label: projectName(link.repositoryId), alive: !terminalStates.has(link.state),
    others: (usersOf.get(link.sessionId) ?? []).filter(other => other.id !== session.id).map(nameOf),
    othersText: (usersOf.get(link.sessionId) ?? []).filter(other => other.id !== session.id).map(other => `${nameOf(other)} (${platformName(other.platform ?? '')})`) }));
  // Stopping asks only when there is a real choice: another session that uses it, a recording, a LAN share, a linked project still running (the ones only it started come checked). Otherwise it stops at once; the logs stay and "Iniciar novamente" brings it back.
  const askStop = (session: Session, { recording = false } = {}) => {
    const also = linksOf(session).filter(link => link.alive && link.startedHere && !link.others.length).map(link => link.sessionId);
    const shared = isSharing(session.id);
    const liveProvider = linksOf(session).some(link => link.alive);
    if (!session.usedBy?.length && !recording && !shared && !liveProvider) { void stop(session.id); return; }
    setAlsoStop(new Set(also)); setAlsoHosts(new Set());
    setConfirmStop({ id: session.id, label: nameOf(session), recording, shared });
  };
  const namesText = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0] ?? '';
  const stoppingUsers = (sessions.find(session => session.id === confirmStop?.id)?.usedBy ?? []).map(user => {
    const host = sessions.find(session => session.id === user.id);
    return { id: user.id, text: [projectName(user.repositoryId), host ? platformName(host.platform ?? '') : '', host?.device].filter(Boolean).join(' · ') };
  });
  const stopCount = 1 + alsoStop.size + alsoHosts.size;
  const stageOf = (session: Session) => session.stage ? session.stageName ?? stageLabel(session.repositoryId ? stagesById[session.repositoryId] : undefined, session.stage) : '';
  const relationOf = (session: Session) => [(session.links?.length ? `Ligado a ${session.links.map(link => `${projectName(link.repositoryId)} (${link.source === 'published' ? 'publicado' : link.sourceMode === 'ref' && link.ref ? link.ref : 'local'})`).join(', ')}` : ''),
    (session.usedBy?.length ? `Usado por ${session.usedBy.map(user => projectName(user.repositoryId)).join(', ')}` : session.unused ? 'Sem app usando' : '')].filter(Boolean).join(' · ');
  const operationName = (operation: InstallOperation) => operation.source.kind === 'branch' ? projectName(operation.source.repositoryId) : operation.source.name || 'Arquivo';
  const rowOfSession = (session: Session): RowView => ({ id: session.id, state: session.state, kind: kindLabel(session), label: nameOf(session), ...sessionCodeParts(session), stage: stageOf(session), variant: session.variant ?? '',
    platform: session.platform ?? '', device: session.device ?? '', status: statusOf(session), createdAt: session.createdAt, updatedAt: session.updatedAt, ended: terminalStates.has(session.state), relation: relationOf(session) });
  const rowOfInstall = (operation: InstallOperation): RowView => ({ id: operation.id, state: operation.state, kind: kindLabel(operation), label: operationName(operation), ...installCodeParts(operation),
    stage: operation.source.kind === 'branch' ? stageLabel(stagesById[operation.source.repositoryId], operation.source.stage) : '', variant: operation.source.variant ?? '', platform: operation.platform, device: operation.device.name,
    status: installStatus(operation), createdAt: operation.createdAt, updatedAt: operation.updatedAt, ended: !isActive(operation), relation: '' });
  // Sessions and installs are one list, newest first.
  const rows = [...sessions.map(rowOfSession), ...installs.operations.map(rowOfInstall)].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const activeRows = rows.filter(row => !row.ended);
  const history = rows.filter(row => row.ended);
  const needle = historySearch.trim().toLowerCase();
  const shownHistory = needle ? history.filter(row => [row.label, row.code, row.version, row.stage, row.variant].some(text => text.toLowerCase().includes(needle))) : history;
  const chosen = shownHistory.filter(row => checked.has(row.id));
  const chosenInstalls = chosen.filter(row => installIds.current.has(row.id)).length, chosenSessions = chosen.length - chosenInstalls;
  const removeTitle = chosenInstalls === 0 ? (chosenSessions > 1 ? `Excluir ${chosenSessions} sessões?` : 'Excluir esta sessão?') : chosenSessions === 0 ? (chosenInstalls > 1 ? `Excluir ${chosenInstalls} instalações?` : 'Excluir esta instalação?') : `Excluir ${chosen.length} itens?`;
  const allChosen = shownHistory.length > 0 && chosen.length === shownHistory.length;
  const toggle = (id: string) => setChecked(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  const pickSession = (id: string) => { requested.current = ''; setSelectedId(id); setShowAll(false); };
  const showErrors = (id: string) => { pickSession(id); setErrorsRequest(id); };
  const itemProps = { selectedId, setSelectedId: pickSession };
  const selectedInstall = installs.operations.find(operation => operation.id === selectedId);
  const selectedRow = rows.find(row => row.id === selectedId);
  const listing = showAll || !selectedRow;
  // One select replaces the list while an item is open; "Todas as sessões" brings the whole list back.
  const choices = [...activeRows, ...(selectedRow?.ended ? [selectedRow] : [])]
    .map(row => ({ id: row.id, text: [row.label, row.stage, platformName(row.platform), row.status[0]].filter(Boolean).join(' · ') }));
  const workspace = !showAll && (selected && selectedRow ? <SessionWorkspace key={selected.id} row={selectedRow} choices={choices} pick={pickSession} showAll={() => setShowAll(true)} session={selected} label={nameOf(selected)} stage={stageOf(selected)} active={active && visible}
    errorsRequest={errorsRequest === selected.id} onErrorsShown={() => setErrorsRequest('')} stopping={stoppingIds.has(selected.id) || selected.state === 'STOPPING'} rerunning={rerunningId === selected.id} revealing={revealingId === selected.id}
    askStop={extra => askStop(selected, extra)} retryStop={() => { void stop(selected.id); }} links={linksOf(selected)} switchLink={(repositoryId, source) => { const link = linksOf(selected).find(item => item.repositoryId === repositoryId); if (link) setConfirmSwitch({ sessionId: selected.id, repositoryId, label: link.label, source }); }} usedBy={(selected.usedBy ?? []).map(user => ({ id: user.id, label: projectName(user.repositoryId) }))} openSession={pickSession} relink={repositoryId => { void relink(selected.id, repositoryId); }} relinking={repositoryId => relinking.has(`${selected.id}|${repositoryId}`)} rerun={() => { void rerun(selected.id); }} revealArtifact={() => { void revealArtifact(selected.id); }} showErrors={() => showErrors(selected.reason === 'LINKED_PROVIDER_FAILED' ? selected.links?.find(link => link.state === 'FAILED')?.sessionId ?? selected.id : selected.id)} />
    : selectedInstall && selectedRow && <InstallWorkspace key={selectedInstall.id} operation={selectedInstall} row={selectedRow} choices={choices} pick={pickSession} showAll={() => setShowAll(true)} active={active && visible} />);
  return <PollHealthSlot value={reportPoll}><section aria-labelledby="sessions-title" className="sessions">
    <span id="sessions-title" className="sr-only">Sessões</span>
    {stalled && <div className="section-head"><div /><button type="button" onClick={() => { void refresh(); void refreshCatalog(); void reloadInstalls(); }}><RefreshCw size={iconSize.md} aria-hidden="true" />Tentar de novo</button></div>}
    {loading && <Skeleton label="Carregando sessões…" />}
    {stalled && <p role="status" className="notice" data-tone="warn">{pollStalledText}</p>}
    {stopError && <p role="alert">{stopError}</p>}
    {removeFailure && <p role="alert">{removeFailure}</p>}
    {keptLive.length > 0 && <p role="alert" data-testid="remove-live">{keptLive.length > 1 ? `${keptLive.length} sessões continuam em andamento` : '1 sessão continua em andamento'}. Pare a sessão antes de excluir.</p>}
    {keptUncertain.length > 0 && <p role="alert" data-testid="remove-uncertain">O Runner não conseguiu confirmar que {keptUncertain.length > 1 ? `${keptUncertain.length} sessões pararam` : '1 sessão parou'}, então não {keptUncertain.length > 1 ? 'foram excluídas' : 'foi excluída'}.{' '}
      <button type="button" className="link" disabled={verifying} onClick={() => { void verify(keptUncertain.map(item => item.id)); }}>{verifying ? 'Verificando…' : 'Verificar de novo'}</button></p>}
    {artifactError && <p role="alert">{artifactError}</p>}
    {rerunMessage && <p aria-live="polite" className="notice" data-tone="warn">{rerunMessage}</p>}
    {!loading && rows.length === 0 && !stalled && <div className="empty-state"><Terminal className="empty-icon" aria-hidden="true" /><h2>Nenhuma sessão ainda</h2>
      <p>{catalogState === 'empty' ? 'Cadastre um projeto para iniciar a primeira sessão. O aparelho e os logs aparecem aqui.' : 'Inicie uma sessão para acompanhar o aparelho e os logs aqui.'}</p>
      {catalogState === 'loading' && <p role="status">Consultando seus projetos…</p>}
      {catalogState === 'error' && <p role="alert">{messageFor('CORE_FAILURE')}</p>}
      {catalogState === 'empty' && onConfigureRepositories && <button type="button" className="primary" onClick={onConfigureRepositories}><Plus size={iconSize.md} aria-hidden="true" />Adicionar projeto</button>}
      {catalogState === 'ready' && onNewSession && <button type="button" className="primary" onClick={onNewSession}><Play size={iconSize.md} aria-hidden="true" />Iniciar sessão</button>}
    </div>}
    {installs.error && <p className="notice" data-tone="warn" role="status">O Runner não conseguiu ler as instalações. Elas voltam quando o Runner responder.</p>}
    {listing && activeRows.length > 0 && <><SessionHead /><section className="session-list" aria-label="Sessões em andamento">{activeRows.map(row => <SessionRow key={row.id} row={row} live {...itemProps} />)}</section></>}
    {workspace}
    {listing && history.length > 0 && <details className="session-history" open>
      <summary><History size={16} aria-hidden="true" />Sessões anteriores ({history.length})</summary>
      <input type="search" className="session-search" aria-label="Buscar sessão" placeholder="Buscar por projeto, branch, versão ou ambiente" value={historySearch} onChange={event => { setHistorySearch(event.target.value); setHistoryShown(HISTORY_PAGE); }} />
      {shownHistory.length > 0 && <SelectionBar total={shownHistory.length} chosen={chosen.length} removing={removing} onRemove={() => setConfirmRemove(true)}
        onToggleAll={() => setChecked(allChosen ? new Set() : new Set(shownHistory.map(row => row.id)))} />}
      <><SessionHead check /><section className="session-list" aria-label="Sessões anteriores">{shownHistory.slice(0, historyShown).map(row => <SessionRow key={row.id} row={row} checked={checked.has(row.id)} toggle={() => toggle(row.id)} {...itemProps} />)}
        {!shownHistory.length && <p className="log-empty">Nenhuma sessão deste projeto.</p>}</section>
        {shownHistory.length > historyShown && <button type="button" className="link" onClick={() => setHistoryShown(count => count + HISTORY_PAGE)}>Mostrar mais {Math.min(HISTORY_PAGE, shownHistory.length - historyShown)} de {shownHistory.length - historyShown}</button>}</>
    </details>}
    <ConfirmDialog open={confirmRemove} title={removeTitle} confirmLabel="Excluir" onCancel={() => setConfirmRemove(false)}
      onConfirm={() => { setConfirmRemove(false); void remove(chosen.map(row => row.id)); }}>
      {chosenSessions > 0 && <p>Os logs e a pasta {chosenSessions > 1 ? 'dessas sessões' : 'desta sessão'} são apagados. Capturas salvas e o app instalado continuam.</p>}
      {chosenInstalls > 0 && <p>O histórico {chosenInstalls > 1 ? 'dessas instalações' : 'desta instalação'} é apagado. O app instalado no aparelho continua.</p>}
    </ConfirmDialog>
    <ConfirmDialog open={!!confirmSwitch} title={confirmSwitch?.source === 'published' ? 'Usar o endereço publicado?' : 'Voltar para o seu código?'} confirmLabel="Trocar" confirmTone="primary"
      onCancel={() => setConfirmSwitch(null)} onConfirm={() => { const target = confirmSwitch; setConfirmSwitch(null); if (target) void relink(target.sessionId, target.repositoryId, target.source); }}>
      {confirmSwitch?.source === 'published'
        ? <p>O app vai recarregar com {confirmSwitch.label} publicado (cerca de 1 min, sem reinstalar no aparelho). A sessão de {confirmSwitch.label} continua rodando; pare-a se não for mais usar.</p>
        : <p>O app vai recarregar com o seu código de {confirmSwitch?.label} (cerca de 1 min, sem reinstalar no aparelho). Se a sessão de {confirmSwitch?.label} estiver parada, ela inicia de novo.</p>}
    </ConfirmDialog>
    <ConfirmDialog open={!!confirmStop} title={`Parar ${confirmStop?.label ?? ''}?`} confirmLabel={stopLabel(confirmStop?.label ?? '', stopCount)} onCancel={() => setConfirmStop(null)}
      onConfirm={() => { const target = confirmStop; setConfirmStop(null); const session = sessions.find(item => item.id === target?.id); if (target && session) void stopChosen(target.id, linksOf(session).filter(link => link.alive), [...alsoHosts]); }}>
      <p>{confirmStop?.label}: {stopEffect(sessions.find(session => session.id === confirmStop?.id))}</p>
      {stoppingUsers.length > 0 && <>
        <p>Usado por {stoppingUsers.length} {stoppingUsers.length > 1 ? 'apps' : 'app'}. {stoppingUsers.length > 1 ? 'Eles seguem rodando' : 'Ele segue rodando'} com o endereço publicado.</p>
        <StopAlso legend="Parar também" testId="stop-hosts" items={stoppingUsers} checked={alsoHosts} onToggle={(id, on) => setAlsoHosts(current => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; })} /></>}
      {confirmStop?.recording && <p className="hint">A gravação em andamento termina e é salva.</p>}
      {confirmStop?.shared && <p className="hint">O compartilhamento na rede local é encerrado.</p>}
      {(() => { const target = sessions.find(session => session.id === confirmStop?.id); const alive = target ? linksOf(target).filter(link => link.alive) : [];
        return <><StopAlso legend="Parar também" testId="stop-providers" checked={alsoStop} onToggle={(id, on) => setAlsoStop(current => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; })}
          items={alive.map(link => ({ id: link.sessionId, text: link.label, ...(link.others.length ? { note: `Também usado por ${link.othersText.join(', ')}` } : {}) }))} />
          {alive.filter(link => link.others.length && alsoStop.has(link.sessionId)).map(link => <p key={link.sessionId} className="hint">{namesText(link.othersText)} {link.others.length > 1 ? 'passam' : 'passa'} a usar o endereço publicado de {link.label}.</p>)}</>; })()}
    </ConfirmDialog>
  </section></PollHealthSlot>;
}

/** "há 12 min" for a running session; refreshed twice a minute, only while it runs. */
const SessionHead = ({ check = false }: { check?: boolean }) => <div className="session-head" data-check={check || undefined} aria-hidden="true"><span>Projeto</span><span>Versão</span><span>Código</span><span>Ambiente</span><span>Aparelho</span><span>Estado</span><span>Horário</span><span>Duração</span></div>;

/** How long the item ran: ticking while it runs, fixed at its last change once it ended. */
function useDuration(row: Pick<RowView, 'createdAt' | 'updatedAt' | 'ended'>, live: boolean) {
  const running = live && !row.ended;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const tick = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [running]);
  if (!row.createdAt) return '';
  const end = running ? now : row.ended && row.updatedAt ? new Date(row.updatedAt).getTime() : NaN;
  return Number.isNaN(end) ? '' : formatDuration(end - new Date(row.createdAt).getTime());
}

/** The only part of a row the 1 s clock redraws. */
function Duration({ row, live }: { row: Pick<RowView, 'createdAt' | 'updatedAt' | 'ended'>; live: boolean }) {
  return <span className="session-duration">{useDuration(row, live)}</span>;
}

/** The list read again is the same list: what a row shows changes only with these fields. */
const versionOf = (session: Session) => [session.id, session.state, session.updatedAt, session.appStatus, session.readiness, session.links?.map(link => `${link.state}${link.source ?? ''}${link.fallbackReason ?? ''}`).join(), session.usedBy?.length, session.unused].join('|');
const unchanged = (before: Session[], after: Session[]) => before.length === after.length && before.every((session, at) => versionOf(session) === versionOf(after[at]));
const HISTORY_PAGE = 50;
const when = (at?: string) => at ? new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const whenFull = (at?: string) => at ? new Date(at).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' }) : undefined;
function sessionDetails(session: Session, project: string, stage: string): [string, string][] {
  // Live Reload keeps following the folder: the commit recorded is the one it started from.
  const start = session.sourceMode === 'local' ? ' de partida' : '';
  return [
    ['Projeto', project],
    ['Ambiente', stage],
    ...(session.variant ? [['Variante', session.variant] as [string, string]] : []),
    ['Plataforma', platformName(session.platform ?? '')],
    ...(session.device ? [['Aparelho', [session.device, session.deviceOs].filter(Boolean).join(' · ')] as [string, string]] : []),
    ...(session.deviceProfile ? [['Perfil do app', session.deviceProfile] as [string, string]] : []),
    ['Tipo', kindLabel(session)],
    ...(session.appVersion ? [['Versão do app', session.appVersion] as [string, string]] : []),
    ...(session.sourceMode === 'ref' && session.ref ? [['Branch pedida', session.ref] as [string, string]] : []),
    ...(session.createdAt ? [['Início', whenFull(session.createdAt) ?? ''] as [string, string]] : []),
    ...(session.commit?.branch ? [['Branch', session.commit.branch] as [string, string]] : []),
    ...(session.commit?.author ? [[`Autor do commit${start}`, session.commit.author] as [string, string]] : []),
    ...(session.commit?.message ? [[`Mensagem do commit${start}`, session.commit.message] as [string, string]] : []),
    ...(session.commitSha ? [[session.sourceMode === 'local' ? 'Commit de partida (SHA)' : 'Versão do código (SHA)', session.commitSha] as [string, string]] : []),
    ...(session.reason ? [['Código do problema', session.reason] as [string, string]] : []),
    ...(session.artifact ? [['App gerado', `${session.artifact.name} · ${megabytes(session.artifact.bytes)}`] as [string, string]] : []),
    ['Identificador da sessão', session.id],
  ];
}

const LINKED_STEP: [string, string[]] = ['Projetos ligados', ['PHASE_LINKED_START', 'PHASE_LINKED_PROVIDER', 'PHASE_LINKED_WAIT']];
const PHASE_STEPS: [label: string, codes: string[]][] = [
  ['Copiar código', ['PHASE_STAGE_SOURCE']],
  ['Dependências', ['PHASE_NODE_INSTALL', 'PHASE_DEPENDENCIES']],
  ['Preparar', ['PHASE_CONFIG', 'PHASE_BUILD', 'PHASE_BUILD_REUSED', 'PHASE_ARTIFACT']],
  ['Iniciar', ['PHASE_SERVER', 'PHASE_DEVICE', 'PHASE_INSTALL', 'PHASE_FIRST_REQUEST']],
];

/** One quiet line while the session gets ready: where it is among copy, dependencies, prepare and start, with how long it has taken and what it is doing now. */
function SessionProgress({ session }: { session: Session }) {
  const [codes, setCodes] = useState<string[]>([]);
  const [linkedNotes, setLinkedNotes] = useState<string[]>([]);
  const [phaseNote, setPhaseNote] = useState('');
  const { showNotice, failed, succeeded } = usePollHealth();
  const waiting = !terminalStates.has(session.state) && !isUncertain(session) && session.state !== 'APP_READY' && !readiness(session);
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    let querying = false;
    let again = false;
    let seen: { id?: string; code?: string; message?: string }[] = [];
    const load = async (): Promise<boolean> => {
      if (querying) { again = true; return true; }
      querying = true;
      let answered = false;
      try {
        const since = seen.at(-1)?.id;
        const result = await window.runner.invoke('logs.query', { sessionId: session.id, channel: 'runner', limit: 200, ...(since ? { since } : {}) });
        if (!live) return true;
        if (!Array.isArray(result)) throw new Error('Invalid logs');
        if (!since || result.length) {
          seen = since ? [...seen, ...result].slice(-200) : result;
          setCodes(seen.flatMap(item => typeof item.code === 'string' ? [item.code] : []));
          setLinkedNotes(seen.filter(item => item.code === 'PHASE_LINKED_PROVIDER' && typeof item.message === 'string').map(item => item.message as string));
          setPhaseNote(seen.filter(item => item.code?.startsWith('PHASE_') && item.code !== 'PHASE_LINKED_PROVIDER' && typeof item.message === 'string').at(-1)?.message ?? '');
        }
        succeeded();
        answered = true;
      } catch { if (live) failed(); }
      finally { querying = false; if (again && live) { again = false; void load(); } }
      return answered;
    };
    succeeded();
    const stopWatching = watchLogs(session.id, load);
    return () => { live = false; stopWatching(); };
  }, [session.id, waiting, failed, succeeded]);
  const elapsed = useDuration({ createdAt: session.createdAt, ended: false }, waiting);
  if (!waiting) return null;
  const steps = linkedNotes.length ? [...PHASE_STEPS.slice(0, 3), LINKED_STEP, ...PHASE_STEPS.slice(3)] : PHASE_STEPS;
  const current = Math.max(0, ...steps.map(([, group], index) => codes.some(code => group.includes(code)) ? index : 0));
  return <><ol className="steps" aria-label="Etapas da sessão">{steps.map(([label], index) =>
    <li key={label} data-state={index < current ? 'done' : index === current ? 'active' : 'todo'} aria-current={index === current ? 'step' : undefined}>{label}</li>)}</ol>
    {(elapsed || phaseNote) && <p className="hint" data-testid="phase-progress">{[phaseNote, elapsed && `em andamento há ${elapsed}`].filter(Boolean).join(' · ')}</p>}
    {linkedNotes.length > 0 && <p className="hint" role="status" data-testid="linked-progress">{linkedNotes.at(-1)}</p>}
    {showNotice && <p className="hint" role="status">{pollStalledText}</p>}</>;
}

const SessionRow = memo(function SessionRow({ row, live = false, selectedId, setSelectedId, checked, toggle }: { row: RowView; live?: boolean; selectedId: string; setSelectedId: (id: string) => void; checked?: boolean; toggle?: () => void }) {
  const identity = [spoken(row), when(row.createdAt) && `iniciada ${when(row.createdAt)}`].filter(Boolean).join(', ');
  return <article data-testid="session-card" className="session-item" data-state={row.state} data-kind={row.kind} aria-label={identity} aria-current={selectedId === row.id ? 'true' : undefined} data-checkable={toggle ? 'true' : undefined}>
    {toggle && <input type="checkbox" className="session-check" aria-label={`Selecionar ${identity}`} checked={checked} onChange={toggle} />}
    <button type="button" className="session-row" aria-pressed={selectedId === row.id} onClick={() => setSelectedId(row.id)}>
      <span className="session-project"><strong title={row.label}>{row.label}</strong><KindTag kind={row.kind} />{row.relation && <small data-testid="session-relation">{row.relation}</small>}</span>
      <span className="session-version" data-testid="session-row-version" title={row.version}>{row.version}</span>
      <span className="session-code" data-testid="session-row-code" title={row.code}>{row.code}</span>
      <span className="session-env" title={row.stage}>{row.stage}{row.variant && <small>{row.variant}</small>}</span>
      <span className="session-platform" title={row.device || platformName(row.platform)}><PlatformIcon platform={row.platform} />{row.device || platformName(row.platform)}</span>
      <span className="session-status" data-testid="session-status"><span className="badge" data-tone={row.status[1]} title={row.status[0]}>{row.status[0]}</span></span>
      <time dateTime={row.createdAt} title={whenFull(row.createdAt)}>{when(row.createdAt)}</time>
      <Duration row={row} live={live} />
    </button>
  </article>;
}, (before, after) => before.live === after.live && before.selectedId === after.selectedId && before.checked === after.checked && Boolean(before.toggle) === Boolean(after.toggle)
  && Object.entries(before.row).every(([key, value]) => key === 'status' ? after.row.status[0] === before.row.status[0] && after.row.status[1] === before.row.status[1] : value === after.row[key as keyof RowView]));

type WorkspaceProps = { row: RowView; choices: { id: string; text: string }[]; pick: (id: string) => void; showAll: () => void; session: Session; label: string; stage: string; active: boolean; errorsRequest: boolean; onErrorsShown: () => void; stopping: boolean; rerunning: boolean; revealing: boolean;
  links: LinkView[]; switchLink: (repositoryId: string, source: 'local' | 'published') => void; usedBy: { id: string; label: string }[]; openSession: (id: string) => void; relink: (repositoryId: string) => void; relinking: (repositoryId: string) => boolean;
  askStop: (extra: { recording: boolean }) => void; retryStop: () => void; rerun: () => void; revealArtifact: () => void; showErrors: () => void };

/** The Live Reload seal: waiting until the device asks this Mac for its first screen, then connected for good. A device that is quiet is just an app in use, not one that stopped. */
function LiveBadge({ requests, tested }: { requests?: number; tested?: boolean }) {
  const state = requests === undefined ? '' : requests ? 'connected' : 'waiting';
  const text = `${tested ? 'Branch no Runner' : 'Live Reload'}${{ '': '', waiting: ' · aguardando', connected: ' · conectado' }[state]}`;
  const title = { '': undefined, waiting: 'Aguardando o aparelho pedir a primeira tela', connected: 'O aparelho carregou o app a partir deste computador' }[state];
  return <span className="badge" title={title} data-tone={state === 'waiting' ? 'warn' : state === 'connected' ? 'ok' : undefined} data-testid="session-live">{text}</span>;
}

/** What stopping does to the app: a session's app depends on the Runner and leaves the device; only the Install screen leaves an app that works alone. */
function stopEffect(session?: Session) {
  if (!session || session.platform === 'web') return 'o app para de rodar no navegador.';
  return 'o app sai do aparelho, porque ele depende do Runner (só o app instalado pela tela Instalar funciona sem ele). O emulador ou simulador que o Runner ligou é desligado, se nenhuma outra sessão o usa.';
}

type Observe = 'logs' | 'inspector' | 'environment' | 'performance';
/** What a running session lets the person watch, one place each. */
const observeTabs: [Observe, string, typeof ScrollText][] = [['logs', 'Logs', ScrollText], ['inspector', 'Inspetor', SquareMousePointer], ['environment', 'Aparelho e rede', SlidersHorizontal], ['performance', 'Desempenho', Gauge]];

/** The tab the person was on stays when another session opens. */
let lastObserve: Observe = 'logs';

/** The open session: the session in its header (code, Live Reload, Parar), the device beside its screen (its own Capturar and Gravar) and what to watch in tabs. */
function SessionWorkspace({ row, choices, pick, showAll, session, label, stage, active, errorsRequest, onErrorsShown, stopping, rerunning, revealing, links, switchLink, usedBy, openSession, relink, relinking, askStop: askToStop, retryStop, rerun, revealArtifact, showErrors }: WorkspaceProps) {
  const [controls, setControls] = useState<DeviceControls | null>(null);
  const askStop = () => askToStop({ recording: Boolean(controls?.recording) });
  const [screenLive, setScreenLive] = useState(false);
  const [observe, setObserve] = useState<Observe>(lastObserve);
  const [inspectorOpened, setInspectorOpened] = useState('');
  const [picking, setPicking] = useState(false);
  useEffect(() => { if (observe !== 'inspector') setPicking(false); }, [observe]);
  useEffect(() => { if (observe === 'inspector') setInspectorOpened(session.id); }, [observe, session.id]);
  // The Elements panel's own arrow picks on the mirrored screen, as in Chrome: the pointer is over the mirror, not the page.
  useEffect(() => window.runner.on(message => {
    const { sessionId: id, on } = (message.payload ?? {}) as { sessionId?: string; on?: boolean };
    if (message.event === 'inspector.inspectMode' && id === session.id) setPicking(Boolean(on));
  }), [session.id]);
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  useEffect(() => { if (copied === 'idle') return; const timer = setTimeout(() => setCopied('idle'), 2500); return () => clearTimeout(timer); }, [copied]);
  const identity = [spoken(row), when(row.createdAt) && `iniciada ${when(row.createdAt)}`].filter(Boolean).join(', ');
  const terminal = terminalStates.has(session.state);
  const uncertain = isUncertain(session);
  const running = ['RUNNING', 'APP_READY'].includes(session.state);
  // What the installed app depends on: Live Reload loads from this computer, a Branch app is self-contained on the device.
  const liveState = session.liveReload?.state;
  const sourceNote = running && session.platform !== 'web' && liveState === 'ACTIVE' ? 'Este app precisa do Runner aberto; para usar sem ele, escolha Instalar o app.'
    : running && session.platform !== 'web' && session.liveReload?.code === 'LIVE_RELOAD_BRANCH_APP' ? `Instalado em ${session.device ?? 'o aparelho'}; funciona sem o Runner.` : '';
  // The inspector, the environment and the measures read a live app: with the session over only the logs remain.
  useEffect(() => { if (!running) setObserve('logs'); }, [running]);
  // Only a web session has an address worth opening or copying; a module served to a host (remoteUrl) is copied, never opened: the host's page is what shows it.
  const link = running && session.platform === 'web' && (session.remoteUrl || session.serverUrl);
  const address = session.remoteUrl ? session.remoteUrl.replace(/remoteEntry\.m?js$/, '') : `${session.serverUrl}/`;
  const hasDevice = Boolean(session.screen && running);
  const physicalIphone = session.platform === 'ios' && !session.simulator;
  const note = hasDevice && session.platform !== 'web' && session.readiness === 'APP_LAUNCHED' ? '' : readiness(session);
  const status = [note, session.state === 'APP_READY' && session.appWarnings ? `${session.appWarnings} ${session.appWarnings === 1 ? 'aviso' : 'avisos'} do app` : ''].filter(Boolean).join(' · ');
  const liveBadge = liveState === 'ACTIVE' && !terminal ? <LiveBadge requests={session.deviceRequests} tested={session.sourceMode === 'ref'} /> : null;
  // What the saved files are called: project, then the branch it ran, then what the file is.
  const fileBase = [label, session.sourceMode === 'ref' ? session.ref : session.commit?.branch].filter(Boolean).join('-');
  const logs = <SessionLogs sessionId={session.id} fileName={`${fileBase}-logs`} visible={!running || observe === 'logs'} state={session.state} label={[label, stage].filter(Boolean).join(' · ')} active={active} errorsRequest={errorsRequest} onErrorsShown={onErrorsShown} about={sessionDetails(session, label, stage)} />;
  return <div className="session-space" data-testid="session-space">
    <SpaceBar choices={choices} id={session.id} pick={pick} showAll={showAll} actionsLabel="Ações da sessão" identity={<SessionFacts row={row} />}
      facts={[status && <li key="state"><span data-testid="session-state">{status}</span></li>, sourceNote && <li key="note"><span className="session-note" data-testid="session-source-note">{sourceNote}</span></li>, liveBadge && <li key="live">{liveBadge}</li>].filter(Boolean)}
      actions={<>
        {session.platform === 'web' && session.serverUrl && running && <ShareButton sessionId={session.id} />}
        {link && !session.remoteUrl && <a className="button" href={address} target="_blank" rel="noreferrer" title="Abrir no navegador"><ExternalLink size={16} aria-hidden="true" />Abrir</a>}
        {terminal && !uncertain
          ? <button type="button" className={failureOf(session) ? 'primary' : undefined} aria-label={`Iniciar novamente ${identity}`} disabled={rerunning} aria-busy={rerunning} onClick={rerun}>
            <Play size={iconSize.md} aria-hidden="true" />{rerunning ? 'Verificando…' : 'Iniciar novamente'}</button>
          : <button type="button" data-testid="session-stop" aria-label={`${uncertain ? 'Tentar parar de novo' : 'Parar'} ${identity}`} disabled={stopping} onClick={uncertain ? retryStop : askStop}><Square size={iconSize.md} aria-hidden="true" />{stopping ? 'Parando…' : uncertain ? 'Tentar parar de novo' : 'Parar'}</button>}
        {(link || session.artifact || controls?.powerOff) && <MoreMenu label="Mais ações">{close => <>
          {link && <button type="button" role="menuitem" className="ghost" onClick={() => { close(); navigator.clipboard.writeText(address).then(() => setCopied('ok'), () => setCopied('failed')); }}><Copy size={iconSize.md} aria-hidden="true" />Copiar endereço</button>}
          {session.artifact && <button type="button" role="menuitem" className="ghost" disabled={revealing} onClick={() => { close(); revealArtifact(); }}><FolderOpen size={iconSize.md} aria-hidden="true" />Mostrar o app na pasta</button>}
          {controls?.powerOff && <button type="button" role="menuitem" className="ghost" title="Desliga o emulador agora. O app fecha e a sessão continua aberta, sem aparelho; use Ligar o emulador de novo, ou inicie outra sessão, para ligar outra vez." onClick={() => { close(); controls.powerOff?.(); }}><Power size={iconSize.md} aria-hidden="true" />Desligar o emulador</button>}
        </>}</MoreMenu>}
      </>} />
    <SessionProgress session={session} />
    <div className="session-messages">
      {session.platform === 'web' && session.serverUrl && running && <ShareDetails sessionId={session.id} />}
      {copied !== 'idle' && <SessionNotice tone="info">{copied === 'ok' ? 'Endereço copiado.' : messageFor('CORE_FAILURE')}</SessionNotice>}
      {usedBy.length > 0 && <p className="session-relations" data-testid="session-used-by">Usado por {usedBy.map((user, index) => <Fragment key={user.id}>{index > 0 && ', '}<button type="button" className="link" onClick={() => openSession(user.id)}>{user.label}</button></Fragment>)}</p>}
      {session.unused && <p className="session-relations" data-testid="session-unused">Sem app usando. <button type="button" className="link" disabled={stopping} onClick={askStop}>Parar</button></p>}
      {links.length > 0 && !running && <p className="session-relations" data-testid="session-links">Ligado a {links.map((link, index) => <Fragment key={link.sessionId}>{index > 0 && ', '}<button type="button" className="link" onClick={() => openSession(link.sessionId)}>{link.label}</button></Fragment>)}</p>}
      {links.length > 0 && running && <LinkedProjects links={links} open={openSession} choose={switchLink} busy={relinking} />}
      {running && links.filter(link => link.source === 'published' && (link.fallbackReason === 'failed' || link.fallbackReason === 'stopped')).map(link => <SessionNotice key={link.repositoryId} tone={link.fallbackReason === 'failed' ? 'warn' : 'info'} testId={link.fallbackReason === 'failed' ? 'link-failed' : 'link-fell-stopped'} title={link.fallbackReason === 'failed' ? `${link.label} não subiu` : `${link.label} foi parado`}
        action={<>{link.fallbackReason === 'failed' && link.sessionId && <button type="button" onClick={() => openSession(link.sessionId)}><ScrollText size={iconSize.md} aria-hidden="true" />Ver o erro</button>}
          <button type="button" disabled={relinking(link.repositoryId)} onClick={() => switchLink(link.repositoryId, 'local')}><RotateCcw size={iconSize.md} aria-hidden="true" />Voltar para o seu código</button></>}>
        {link.fallbackReason === 'failed' ? `O app está usando ${link.label} publicado. Corrija o erro e volte para o seu código.` : `O app está usando ${link.label} publicado, porque ele parou antes de ficar pronto.`}</SessionNotice>)}
      {running && links.filter(link => !link.alive && link.source !== 'published').map(link => <SessionNotice key={link.sessionId} alert tone="danger" testId="link-stopped" title={`${link.label} parou`}
        action={<><button type="button" disabled={relinking(link.repositoryId)} onClick={() => relink(link.repositoryId)}><RotateCcw size={iconSize.md} aria-hidden="true" />Iniciar de novo</button>
          <button type="button" disabled={relinking(link.repositoryId)} onClick={() => switchLink(link.repositoryId, 'published')}>Usar o endereço publicado</button></>}>O app ficou sem ele.</SessionNotice>)}
      {failureOf(session) && <SessionNotice alert tone="danger" title="A sessão não chegou ao fim" action={session.state === 'FAILED' ? <button type="button" onClick={showErrors}><ScrollText size={16} aria-hidden="true" />Ver erros</button> : undefined}>{failureOf(session)}</SessionNotice>}
      {running && session.platform !== 'web' && session.appStatus !== 'DEVICE_LOST' && <ControlStatus sessionId={session.id} device={session.device || 'aparelho'} active={active} appConnected={Boolean(session.deviceRequests)} live={screenLive} />}
      {running && liveState === 'FAILED' && <SessionNotice tone="warn" title={session.sourceMode === 'ref' ? 'O app não está recebendo as telas do Runner' : 'O Live Reload não está funcionando'} testId="live-reload-failed"
        action={session.liveReload?.action === 'restart' ? <button type="button" disabled={stopping} onClick={askStop}>Parar para iniciar de novo</button> : undefined}>{messageFor(session.liveReload?.code ?? 'CORE_FAILURE')}</SessionNotice>}
      {running && liveState === 'UNAVAILABLE' && session.liveReload?.code !== 'LIVE_RELOAD_BRANCH_APP' && <SessionNotice tone="info" title="Sem Live Reload" testId="live-reload-unavailable">{messageFor(session.liveReload?.code ?? 'CORE_FAILURE')}</SessionNotice>}
      {running && session.appStatus === 'CLOSED' && <SessionNotice tone="warn" title="App fechado">{messageFor('APP_CLOSED_ON_DEVICE')}</SessionNotice>}
      {running && session.appStatus === 'PAGE_STOPPED' && <PageStoppedNotice sessionId={session.id} />}
      {running && session.appStatus === 'DEVICE_LOST' && <DeviceLostNotice sessionId={session.id} virtual={Boolean(session.emulator || session.simulator)} />}
      {session.appInspector === 'NOT_LISTED' && <SessionNotice tone="info" title="Console e rede do app">O iPhone não listou este app para leitura. Se o Inspetor Web estiver desligado, ligue em Ajustes → Apps → Safari → Avançado.</SessionNotice>}
      {session.appReady === 'FAILED' && <SessionNotice alert tone="danger" title="A tela do app deu erro ao carregar" action={<button type="button" onClick={showErrors}><ScrollText size={16} aria-hidden="true" />Ver erros</button>}>
</SessionNotice>}
    </div>
    {running && (hasDevice || session.platform === 'web') && <NavigationBar key={`navigation-${session.id}`} sessionId={session.id} web={session.platform === 'web'} />}
    <div className={hasDevice ? 'session-work with-device' : 'session-work'}>
      {hasDevice && <div className="session-device">
        <DeviceScreen key={session.id} sessionId={session.id} fileName={fileBase} deviceName={session.device} deviceOs={session.deviceOs} onControls={setControls} onLive={setScreenLive}
          ios={session.platform === 'ios'} emulator={session.emulator} simulator={session.simulator} canStartOver={Boolean(session.artifact?.appId)} kind={session.emulator ? 'Emulador' : session.simulator ? 'Simulador' : 'Aparelho físico'}
          badge={false} picking={picking} onPickEnd={() => setPicking(false)}
          note={physicalIphone && liveState === 'ACTIVE' && !session.deviceRequests && <SessionNotice tone="info">Se o iPhone pedir “Permitir encontrar dispositivos na rede local”, toque em <strong>Permitir</strong>. Use o mesmo Wi-Fi do Mac.</SessionNotice>} />
      </div>}
      {/* The logs keep one place whether the session runs or has ended: they never reload, and the filters and the search stay, when it stops. */}
      <Tabs.Root className="session-observe" data-single={!running || undefined} value={observe} onValueChange={value => { lastObserve = value as Observe; setObserve(value as Observe); }}>
        {running && <Tabs.List className="tabs session-tabs" aria-label="O que observar na sessão">{observeTabs.map(([id, text, Icon]) =>
          <Tabs.Trigger key={id} value={id}><Icon size={iconSize.md} aria-hidden="true" />{text}</Tabs.Trigger>)}</Tabs.List>}
        <Tabs.Content value="logs" forceMount hidden={running && observe !== 'logs'}>{logs}</Tabs.Content>
        {running && <>
          {/* Once opened it stays: coming back does not reload the DevTools frontend or lose the selected element. */}
          <Tabs.Content value="inspector" forceMount hidden={observe !== 'inspector'}>{inspectorOpened === session.id && <Inspector key={`inspector-${session.id}`} sessionId={session.id} platform={session.platform} live={running} active={observe === 'inspector' && active} />}</Tabs.Content>
          <Tabs.Content value="environment">{observe === 'environment' && <EnvironmentPanel key={`environment-${session.id}`} sessionId={session.id} platform={session.platform as 'web' | 'android' | 'ios'} screenOf={session.platform === 'web' ? session.repositoryId : undefined} />}</Tabs.Content>
          <Tabs.Content value="performance">{observe === 'performance' && <PerformancePanel key={`performance-${session.id}`} sessionId={session.id} live={running && active} />}</Tabs.Content>
        </>}
      </Tabs.Root>
    </div>
  </div>;
}
