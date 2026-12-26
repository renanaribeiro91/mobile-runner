import { useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { isRunning } from '../../../../../../../src/shared/domain/sessions/states/session-states.mjs';
import type { SessionList } from '../../page/hooks/use-session-list';

/** Stopping sessions, and switching where a linked project is read from: the two that move what is running. */
export function useSessionStop({ sessions, refresh }: Pick<SessionList, 'sessions' | 'refresh'>) {
  const [stoppingIds, setStoppingIds] = useState<ReadonlySet<string>>(new Set());
  // A warning belongs to what it was about: it shows while that session is in the state it failed in, and goes when the state changes.
  const [stopFailure, setStopFailure] = useState<{ id: string; state: string; text: string } | null>(null);
  const [relinking, setRelinking] = useState<ReadonlySet<string>>(new Set());
  const failed = (id: string, error: unknown) => setStopFailure({ id, state: sessions.find(item => item.id === id)?.state ?? '', text: explain(error) });
  // One switch per link at a time: the second click on the same link is ignored while the server restarts.
  async function relink(sessionId: string, repositoryId: string, source: 'local' | 'published' = 'local', reason?: 'stopped-by-you') {
    const key = `${sessionId}|${repositoryId}`;
    if (relinking.has(key)) return false;
    setStopFailure(null); setRelinking(current => new Set(current).add(key));
    try { await invoke('session.relink', { sessionId, repositoryId, source, ...(reason ? { reason } : {}) }); await refresh(); return true; }
    catch (error) { failed(sessionId, error); return false; }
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
      failed(sessionId, error);
    } finally {
      setStoppingIds(current => new Set([...current].filter(id => id !== sessionId)));
    }
  }
  return {
    relink, stop, stopChosen, stopFailure, clearStopFailure: () => setStopFailure(null),
    isStopping: (id: string) => stoppingIds.has(id),
    isRelinking: (sessionId: string, repositoryId: string) => relinking.has(`${sessionId}|${repositoryId}`),
  };
}
