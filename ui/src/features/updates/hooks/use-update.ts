import { useEffect, useState } from 'react';
import { ask, invoke } from '../../../shared/runner/model/runner';
import { useRunner } from '../../../shared/runner/hooks/use-runner';
import { errorOf, explain, messageFor } from '../../../shared/runner/model/runner-error';
import type { UpdateStatus, UpdateStep } from '../types/update.types';
import { DAY } from '../constants/use-update.constants.ts';
import type { UpdateCheck } from '../types/use-update.types';

/** The version of the Runner: whether there is a newer one, and preparing and applying it. */
export function useUpdate() {
  const [update, setUpdate] = useState<UpdateStatus>({ phase: 'idle' });
  const [versionCheck, setVersionCheck] = useState<{ text: string; detail?: string }>({ text: 'verificando…' });
  const updateFailed = (error: unknown) => setUpdate(current => ({ ...current, phase: 'error', error: explain(error) }));
  async function checkUpdate() {
    setVersionCheck({ text: 'verificando…' });
    try {
      const found = await ask<UpdateCheck>('update.check');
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
  useRunner('update.progress', payload => {
    if (!payload?.step) return;
    const { step, code, installedVersion } = payload;
    setUpdate(current => step === 'failed' ? { ...current, phase: 'error', error: messageFor(code ?? 'UPDATE_PREPARE_FAILED') }
      : step === 'applied' ? { ...current, phase: 'applied', current: typeof installedVersion === 'string' ? installedVersion : current.latest }
      : step === 'ready' ? { ...current, phase: 'ready', step: 'ready' } : { ...current, phase: 'preparing', step: step as UpdateStep });
  });
  async function prepareUpdate() {
    if (!update.latest) return;
    setUpdate(current => ({ ...current, phase: 'preparing', step: 'download', error: undefined, wantsApply: true }));
    try { await invoke('update.prepare', { version: update.latest }); } catch (error) { updateFailed(error); }
  }
  async function applyUpdate() {
    setUpdate(current => ({ ...current, phase: 'applying' }));
    // Answered at once; the swap's outcome arrives as update.progress and the app restarts into the new version.
    try { await invoke('update.apply', {}); }
    catch (error) { updateFailed(error); }
  }
  return { update, versionCheck, checkUpdate, prepareUpdate, applyUpdate, dismissUpdate: () => setUpdate({ phase: 'idle' }) };
}
