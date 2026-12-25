import { useCallback, useEffect, useState } from 'react';
import { invoke } from '../../../../shared/runner/runner';
import { explain } from '../../../../shared/runner/runner-error';
import { removeInstalls } from '../../../installs/model/installs';
import { terminalStates } from '../../shared/model/status';
import type { SessionList } from './use-session-list';
import { isRunning } from '../../../../../../src/shared/domain/sessions/session-states.mjs';
import type { Kept } from '../model/use-session-actions.types';

/** What the person does to a session, which one is being worked on and what went wrong with each. */
export function useSessionActions({ sessions, selectedId, isInstall, pick, refresh, active }: Pick<SessionList, 'sessions' | 'selectedId' | 'isInstall' | 'pick' | 'refresh'> & { active: boolean }) {
  const [stoppingIds, setStoppingIds] = useState<ReadonlySet<string>>(new Set());
  // A warning belongs to what it was about: it shows while that session is in the state it failed in, and goes when the state changes.
  const [stopFailure, setStopFailure] = useState<{ id: string; state: string; text: string } | null>(null);
  const [artifactFailure, setArtifactFailure] = useState<{ id: string; text: string } | null>(null);
  const [revealingId, setRevealingId] = useState('');
  const [rerunningId, setRerunningId] = useState('');
  const [rerunNote, setRerunNote] = useState<{ id: string; text: string; existing?: boolean } | null>(null);
  const [relinking, setRelinking] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState(false);
  const [kept, setKept] = useState<Kept[]>([]);
  const [removeFailure, setRemoveFailure] = useState('');
  const [verifying, setVerifying] = useState(false);
  const clearNotes = useCallback(() => { setStopFailure(null); setArtifactFailure(null); setRerunNote(null); setKept([]); setRemoveFailure(''); }, []);
  // Leaving the screen ends what it was telling.
  useEffect(() => { if (!active) clearNotes(); }, [active, clearNotes]);
  /** @returns whether the list was cleaned; what could not go is told by `kept`. */
  async function remove(ids: string[]) {
    setRemoving(true);
    clearNotes();
    const installIdsChosen = ids.filter(id => isInstall(id)), sessionIds = ids.filter(id => !isInstall(id));
    try {
      if (installIdsChosen.length) await removeInstalls(installIdsChosen);
      const result = sessionIds.length ? await invoke('session.remove', { sessionIds }) as { kept: Kept[] } : { kept: [] };
      setKept(result.kept);
      await refresh();
      return true;
    } catch (error) {
      setRemoveFailure(explain(error));
      return false;
    } finally {
      setRemoving(false);
    }
  }
  async function verify(ids: string[]) {
    setVerifying(true);
    try { await Promise.all(ids.map(sessionId => invoke('session.verify', { sessionId }))); }
    catch (error) { setRemoveFailure(explain(error)); }
    finally { setKept([]); setVerifying(false); }
    await refresh();
  }
  // One switch per link at a time: the second click on the same link is ignored while the server restarts.
  async function relink(sessionId: string, repositoryId: string, source: 'local' | 'published' = 'local', reason?: 'stopped-by-you') {
    const key = `${sessionId}|${repositoryId}`;
    if (relinking.has(key)) return false;
    setStopFailure(null); setRelinking(current => new Set(current).add(key));
    try { await invoke('session.relink', { sessionId, repositoryId, source, ...(reason ? { reason } : {}) }); await refresh(); return true; }
    catch (error) { setStopFailure({ id: sessionId, state: sessions.find(item => item.id === sessionId)?.state ?? '', text: explain(error) }); return false; }
    finally { setRelinking(current => { const next = new Set(current); next.delete(key); return next; }); }
  }
  // The apps of a project that is about to stop, except the ones stopping too, move to its published address first (the person stopped it knowing it).
  async function publishUsers(providerId: string, except: string[]) {
    const staying = (sessions.find(item => item.id === providerId)?.usedBy ?? []).filter(user => !except.includes(user.id)).flatMap(user => {
      const host = sessions.find(item => item.id === user.id);
      const link = host?.links?.find(item => item.sessionId === providerId);
      return host && link && isRunning(host) ? [{ sessionId: user.id, repositoryId: link.repositoryId }] : [];
    });
    return (await Promise.all(staying.map(host => relink(host.sessionId, host.repositoryId, 'published', 'stopped-by-you')))).every(Boolean);
  }
  /** Stops a session with what the person chose to stop along: the apps that use it, the projects only it uses and the ones others use too. */
  async function stopChosen(target: string, { hosts, exclusive, shared }: { hosts: string[]; exclusive: string[]; shared: string[] }) {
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
      await invoke('session.stop', { sessionId, ...(also.length ? { alsoStop: also } : {}) });
      await refresh();
    } catch (error) {
      setStopFailure({ id: sessionId, state: sessions.find(item => item.id === sessionId)?.state ?? '', text: explain(error) });
    } finally {
      setStoppingIds(current => new Set([...current].filter(id => id !== sessionId)));
    }
  }

  async function rerun(sessionId: string) {
    if (rerunningId) return;
    setRerunningId(sessionId); setRerunNote({ id: sessionId, text: 'Verificando as mesmas escolhas…' });
    try {
      const result = await invoke('session.rerun', { sessionId }) as { started: { id: string; existing?: boolean } | null; blockers?: string[] };
      // An identical session was already running: the answer is that one, and the screen says it opened it.
      if (result.started?.existing) { pick(result.started.id); setRerunNote({ id: result.started.id, existing: true, text: 'Já havia uma sessão igual em andamento: abri ela em vez de começar outra.' }); await refresh(); }
      else if (result.started) { setRerunNote(null); await refresh(); }
      else setRerunNote({ id: sessionId, text: (result.blockers ?? []).join(' ') || 'A verificação não terminou. Abra Nova sessão com as mesmas escolhas para ver o que falta.' });
    } catch (error) {
      setRerunNote({ id: sessionId, text: explain(error) });
    }
    finally { setRerunningId(''); }
  }

  async function revealArtifact(sessionId: string) {
    if (revealingId) return;
    setArtifactFailure(null);
    setRevealingId(sessionId);
    try { await invoke('artifact.reveal', { sessionId }); }
    catch (error) { setArtifactFailure({ id: sessionId, text: explain(error) }); }
    finally { setRevealingId(''); }
  }
  const stateOf = (id: string) => sessions.find(session => session.id === id)?.state;
  const keptNow = kept.filter(item => stateOf(item.id) !== undefined);
  return {
    remove, removing, verify, verifying, relink, stop, stopChosen, rerun, revealArtifact,
    isStopping: (id: string) => stoppingIds.has(id), isRerunning: (id: string) => rerunningId === id, isRevealing: (id: string) => revealingId === id,
    isRelinking: (sessionId: string, repositoryId: string) => relinking.has(`${sessionId}|${repositoryId}`),
    notes: {
      stop: stopFailure && stateOf(stopFailure.id) === stopFailure.state ? stopFailure.text : '',
      artifact: artifactFailure && selectedId === artifactFailure.id ? artifactFailure.text : '',
      rerun: rerunNote && selectedId === rerunNote.id && (rerunNote.existing || terminalStates.has(stateOf(rerunNote.id) ?? '')) ? rerunNote.text : '',
      remove: removeFailure, live: keptNow.filter(item => item.reason === 'LIVE'), uncertain: keptNow.filter(item => item.reason === 'UNCERTAIN'),
    },
  };
}
export type SessionActions = ReturnType<typeof useSessionActions>;
