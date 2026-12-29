import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { useRunner } from '../../../../shared/runner/hooks/use-runner';
import { INSTALLABLE_TOOLS } from '../../../../../../src/shared/domain/devices/installable-tools.mjs';
import { explain } from '../../../../shared/runner/model/runner-error';
import { BUSY, ENDED } from '../constants/tool-status.constants.ts';
import { toolProgress } from '../model/tool-progress';
import type { InstallEvent } from '../types/tool-progress.types';
import type { InstallTarget, Installer, ToolInstall } from '../../../requirements/tools/types/install-tool.types';

/** Installs what is missing on this computer. Each tool has its own state: one that is running never holds the others. `check` looks at the machine again and `look` at the new versions. */
export function useToolInstalls({ check, look }: { check: () => Promise<void>; look: () => Promise<void> }): Installer {
  const [toolInstalls, setToolInstalls] = useState<Record<string, ToolInstall>>({});
  // A tool that needs Java first waits here for it, by its own id.
  const chainsRef = useRef<Record<string, InstallTarget>>({});
  const [chains, setChains] = useState<Record<string, InstallTarget>>({});
  const chain = (next: Record<string, InstallTarget>) => { chainsRef.current = next; setChains(next); };
  const unchain = (id: string) => chain(Object.fromEntries(Object.entries(chainsRef.current).filter(([key]) => key !== id)));
  // "Instalar tudo que falta": one tool at a time. One that fails says so on its own line and the next goes on; Cancelar stops the rest.
  const queueRef = useRef<InstallTarget[]>([]), activeRef = useRef('');
  const [queue, setQueue] = useState<Installer['queue']>(null);
  function advance() {
    const target = queueRef.current.shift();
    activeRef.current = target?.id ?? '';
    if (!target) { setQueue(null); return; }
    setQueue(current => current && { ...current, done: current.total - queueRef.current.length - 1, waiting: queueRef.current.map(item => item.id) });
    void installTool(target);
  }
  function settled(id: string, status: string) {
    if (activeRef.current !== id || BUSY.includes(status)) return;
    if (status === 'cancelled') queueRef.current = [];
    advance();
  }
  /** What was installed stays on its line until the machine has been looked at: its button never comes back in between. */
  async function confirm(id: string) {
    await Promise.all([check(), id.endsWith('-update') ? look() : undefined]);
    setToolInstalls(current => current[id]?.status === 'installed' ? Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)) : current);
  }
  useRunner('doctor.install', payload => {
    if (!payload?.id || !payload.status || !INSTALLABLE_TOOLS[payload.id]) return;
    const event = payload as InstallEvent;
    const { id, status } = event;
    setToolInstalls(current => current[id]?.status === 'cancelling' && status === 'started' ? current : { ...current, [id]: toolProgress(event) });
    if (status === 'started') return;
    if (status === 'installed') void confirm(id);
    for (const next of Object.values(chainsRef.current).filter(target => target.before?.id === id)) { unchain(next.id); if (status === 'installed') void installTool(next); }
    settled(id, status);
  });
  const recheck = () => { setToolInstalls(current => Object.fromEntries(Object.entries(current).filter(([, state]) => state.status !== 'waiting'))); void check(); };
  // The person comes back from Apple's installer: look again without being asked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reassina quando toolInstalls muda; recheck não lê estado.
  useEffect(() => {
    const back = () => { if (Object.values(toolInstalls).some(state => state.status === 'waiting')) recheck(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [toolInstalls]);
  const markFailed = (id: string, error: unknown) => setToolInstalls(current => ({ ...current, [id]: { status: 'failed', message: explain(error) } }));
  const isBusy = (id: string) => BUSY.includes(toolInstalls[id]?.status ?? '');
  async function installTool(target: InstallTarget) {
    setToolInstalls(current => ({ ...current, [target.id]: { status: 'started' } }));
    try { await invoke('doctor.install', target.payload); }
    catch (error) { markFailed(target.id, error); settled(target.id, 'failed'); }
  }
  async function cancelTool(target: InstallTarget) {
    setToolInstalls(current => ENDED.includes(current[target.id]?.status ?? '') ? current : { ...current, [target.id]: { ...current[target.id], status: 'cancelling' } });
    try { await invoke('doctor.install', { ...target.payload, action: 'cancel' }); }
    catch (error) { markFailed(target.id, error); }
  }
  return {
    queue,
    startAll: targets => {
      if (activeRef.current || !targets.length) return;
      queueRef.current = [...targets]; setQueue({ done: 0, total: targets.length, waiting: [] }); advance();
    },
    state: target => {
      if (queue?.waiting.includes(target.id)) return { status: 'queued' };
      if (!target.before) return toolInstalls[target.id];
      const java = toolInstalls[target.before.id];
      if (chains[target.id]) return java && { ...java, stage: 'Etapa 1 de 2, Java' };
      return toolInstalls[target.id] ?? (java && ['failed', 'cancelled'].includes(java.status) ? java : undefined);
    },
    start: target => {
      if (!target.before) { void installTool(target); return; }
      chain({ ...chainsRef.current, [target.id]: target });
      if (!isBusy(target.before.id)) void installTool(target.before);
    },
    cancel: target => {
      if (!chainsRef.current[target.id] || !target.before) { void cancelTool(target); return; }
      const java = target.before;
      // Another tool may be waiting for the same Java: it goes on for that one.
      if (Object.values(chainsRef.current).some(other => other.id !== target.id && other.before?.id === java.id)) unchain(target.id);
      else void cancelTool(java);
    },
  };
}
