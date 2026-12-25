import { useEffect, useRef, useState } from 'react';
import { invoke, useRunner } from '../../../shared/runner/runner';
import { INSTALLABLE_TOOLS } from '../../../../../src/shared/domain/devices/installable-tools.mjs';
import { explain, messageFor } from '../../../shared/runner/runner-error';
import type { InstallTarget, Installer, ToolInstall } from '../../requirements/model/install-tool.types';

/** Installs what is missing on this computer, one after the other when a tool needs another first. `check` looks at the machine again. */
export function useToolInstalls({ checking, check }: { checking: boolean; check: () => Promise<void> }): Installer {
  const [toolInstalls, setToolInstalls] = useState<Record<string, ToolInstall>>({});
  const chainRef = useRef<InstallTarget | null>(null);
  const [chained, setChained] = useState<InstallTarget | null>(null);
  // "Instalar tudo que falta": one tool at a time. One that fails says so on its own line and the next goes on; Cancelar stops the rest.
  const queueRef = useRef<InstallTarget[]>([]), activeRef = useRef('');
  const [queue, setQueue] = useState<Installer['queue']>(null);
  function advance() {
    const target = queueRef.current.shift();
    activeRef.current = target?.id ?? '';
    if (!target) { setQueue(null); void check(); return; }
    setQueue(current => current && { ...current, done: current.total - queueRef.current.length - 1 });
    void installTool(target);
  }
  function settled(id: string, status: string) {
    if (activeRef.current !== id || ['started', 'cancelling'].includes(status)) return;
    if (status === 'cancelled') queueRef.current = [];
    advance();
  }
  useRunner('doctor.install', payload => {
    if (!payload?.id || !payload.status || !INSTALLABLE_TOOLS[payload.id]) return;
    const { id, status, step, code } = payload as { id: string; status: string; step?: string; code?: string; percent?: number };
    const percent = (payload as { percent?: number }).percent ?? (step === 'download' && payload.totalBytes && payload.receivedBytes !== undefined ? Math.min(100, Math.floor(payload.receivedBytes / payload.totalBytes * 100)) : undefined);
    setToolInstalls(current => current[id]?.status === 'cancelling' && status === 'started' ? current : { ...current, [id]: { status, step, percent, receivedBytes: step === 'download' ? undefined : payload.receivedBytes, totalBytes: step === 'download' ? undefined : payload.totalBytes, message: status === 'failed' ? messageFor(code ?? 'TOOLCHAIN_INSTALL_FAILED') : undefined } });
    const next = chainRef.current;
    if (next && next.before?.id === id && status !== 'started') { chainRef.current = null; setChained(null); if (status === 'installed') { void installTool(next); return; } }
    if (activeRef.current === id) settled(id, status);
    else if (status === 'installed') void check();
  });
  const recheck = () => { setToolInstalls(current => Object.fromEntries(Object.entries(current).filter(([, state]) => state.status !== 'waiting'))); void check(); };
  // The person comes back from Apple's installer: look again without being asked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reassina quando toolInstalls muda; recheck não lê estado.
  useEffect(() => {
    const back = () => { if (Object.values(toolInstalls).some(state => state.status === 'waiting')) recheck(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [toolInstalls]);
  async function installTool(target: InstallTarget) {
    setToolInstalls(current => ({ ...current, [target.id]: { status: 'started' } }));
    try { await invoke('doctor.install', target.payload); }
    catch (error) { setToolInstalls(current => ({ ...current, [target.id]: { status: 'failed', message: explain(error) } })); settled(target.id, 'failed'); }
  }
  async function cancelTool(target: InstallTarget) {
    const terminal = ['cancelled', 'failed', 'installed', 'waiting'];
    setToolInstalls(current => terminal.includes(current[target.id]?.status ?? '') ? current : { ...current, [target.id]: { ...current[target.id], status: 'cancelling' } });
    try { await invoke('doctor.install', { ...target.payload, action: 'cancel' }); }
    catch (error) { setToolInstalls(current => ({ ...current, [target.id]: { status: 'failed', message: explain(error) } })); }
  }
  return {
    blocked: checking || queue !== null,
    queue,
    startAll: targets => { if (activeRef.current || !targets.length) return; queueRef.current = [...targets]; setQueue({ done: 0, total: targets.length }); advance(); },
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
}
