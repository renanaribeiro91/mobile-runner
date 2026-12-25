import { useCallback, useEffect, useRef, useState } from 'react';
import type { Control } from '../../../../../../src/contexts/devices/domain/control/environment-panel.mjs';
import { invoke } from '../../../../shared/runner/runner';
import { explain } from '../../../../shared/runner/runner-error';
import { lastRead, type Changes } from '../model/environment-memory';

/** The device is asked what it accepts for at most this long: the panel never waits in silence. */
const READ_DEADLINE_MS = 8000;
const DEADLINE = Symbol('deadline');
const SLOW_DEVICE = 'O aparelho demorou a responder. Tente de novo; se continuar, confira se ele está ligado e desbloqueado.';
const keyOf = ({ kind, op }: { kind: string; op: string }) => `${kind}.${op}`;

export type RunControl = (control: Control, options?: { params?: Record<string, string | number>; said?: string }) => Promise<boolean>;

/** What the session's device accepts, and the way to change it, one change at a time. */
export function useEnvironment(sessionId: string) {
  const [changes, setChanges] = useState<Changes | null>(() => lastRead.get(sessionId) ?? null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const reads = useRef(0);
  const load = useCallback(async () => {
    const mine = ++reads.current, latest = () => mine === reads.current;
    setProblem('');
    if (!lastRead.has(sessionId)) setChanges(null);
    let late: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<typeof DEADLINE>(resolve => { late = setTimeout(() => resolve(DEADLINE), READ_DEADLINE_MS); });
    try {
      const answer = await Promise.race([invoke('device.capabilities', { sessionId, open: true }), deadline]);
      if (!latest()) return;
      if (answer === DEADLINE) { setProblem(SLOW_DEVICE); return; }
      const read = (answer as { operations?: Changes }).operations ?? {};
      lastRead.set(sessionId, read); setChanges(read);
    } catch (failure) { if (latest()) setProblem(explain(failure)); }
    finally { clearTimeout(late); }
  }, [sessionId]);
  // Opening the tab reads the device again.
  useEffect(() => { void load(); }, [load]);
  const run: RunControl = async (control, { params, said = `${control.label}: feito` } = {}) => {
    setBusy(true); setDone(''); setProblem('');
    try {
      for (const item of control.ops) await invoke('device.operate', { sessionId, kind: item.kind, op: item.op, ...(item.params || params ? { params: { ...item.params, ...params } } : {}) });
      setDone(said);
      return true;
    } catch (failure) { setProblem(explain(failure)); return false; }
    finally { setBusy(false); }
  };
  return {
    changes, problem, busy, done, load, run,
    available: (control: Control) => changes !== null && control.ops.every(item => changes[keyOf(item)]?.via),
    why: (control: Control) => control.ops.map(item => changes?.[keyOf(item)]).find(entry => entry && !entry.via)?.reason,
    /** One line per reason for the whole panel, not one under every row it touches. */
    limits: [...new Set(Object.values(changes ?? {}).flatMap(entry => entry.via && entry.degraded && entry.reason ? [entry.reason] : []))],
    firstReason: Object.values(changes ?? {}).find(entry => entry.reason)?.reason,
  };
}
export type Environment = ReturnType<typeof useEnvironment>;
