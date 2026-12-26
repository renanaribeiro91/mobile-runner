import { useState } from 'react';
import { useBusy } from '../../../../shared/feedback/hooks/use-busy';
import { ask, invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';

const empty = { value: '', saved: null as string | null, shown: false };

/** The value of one variable while it is typed. The saved one is read only when the person asks to see it, and leaves the screen when hidden again. */
export function useVariableValue({ scope, key, filled, onSaved }: { scope: string; key: string; filled: boolean | null; onSaved: () => void }) {
  const [{ value, saved, shown }, setField] = useState(empty);
  const [failure, setFailure] = useState('');
  const { busy, run } = useBusy();
  async function toggle() {
    if (shown) { setField({ value: value === saved ? '' : value, saved: null, shown: false }); return; }
    if (!filled || value) { setField({ value, saved, shown: true }); return; }
    try { const found = await ask<{ value: string }>('secrets.reveal', { scope, key }); setField({ value: found.value, saved: found.value, shown: true }); }
    catch (error) { setFailure(explain(error)); }
  }
  async function save() {
    try { await invoke('secrets.set', { scope, key, value }); setField(empty); setFailure(''); onSaved(); }
    catch (error) { setFailure(explain(error)); }
  }
  return { value, shown, failure, busy, changed: Boolean(value) && value !== saved, change: (next: string) => setField(current => ({ ...current, value: next })), toggle, save: () => run(save) };
}
