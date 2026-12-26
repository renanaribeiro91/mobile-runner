import { useEffect, useState } from 'react';
import { bytesText } from '../../../../../src/shared/domain/values/size/bytes.mjs';
import { invoke, onRunner } from '../../../shared/runner/model/runner';
import { explain } from '../../../shared/runner/model/runner-error';
import type { Holder, Kept, Measure, Result } from '../types/free-space.types';
import { nameOf, reasonOf, sum } from '../model/usage';
import { GROUP_IDS, ITEMS } from '../constants/usage.constants.ts';

/** Measures each group, keeps what the person chose and clears it. */
export function useFreeSpace(active: boolean) {
  const [opened, setOpened] = useState(false);
  const [reload, setReload] = useState(0);
  const [usage, setUsage] = useState<Record<string, Measure>>({});
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  const [holders, setHolders] = useState<Holder[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [kept, setKept] = useState<Kept[]>([]);
  const [installing, setInstalling] = useState(false);
  useEffect(() => {
    if (!opened || !active) return;
    let live = true;
    for (const id of GROUP_IDS) {
      invoke('cache.estimate', { groups: [id] }).then(
        result => { if (live) { setUsage(current => ({ ...current, [id]: (result as Result).groups[id] ?? { bytes: 0, freed: 0 } })); setHolders((result as Result).blockedBy ?? []); setInstalling(Boolean((result as Result).installing)); if (id === 'workingCopies') setKept((result as Result).kept ?? []); } },
        error => { if (live) setUsage(current => ({ ...current, [id]: { failure: explain(error) } })); });
    }
    invoke('catalog.list', {}).then(items => {
      if (live && Array.isArray(items)) setNames(Object.fromEntries(items.flatMap((item: { id?: string; manifest?: { displayName?: string } }) => item?.id && item.manifest?.displayName ? [[item.id, item.manifest.displayName]] : [])));
    }, () => {});
    return () => { live = false; };
  }, [opened, active, reload]);
  // A session starting, stopping or removed changes what blocks the cleaning: measure again, once per burst of events.
  useEffect(() => {
    if (!opened || !active) return;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onRunner('session.*', () => { pending ??= setTimeout(() => { pending = undefined; setReload(count => count + 1); }, 1500); });
    return () => { clearTimeout(pending); unsubscribe(); };
  }, [opened, active]);
  const picked = ITEMS.filter(item => chosen.has(item.id) && sum(item, usage, 'freed') > 0);
  const total = picked.reduce((amount, item) => amount + sum(item, usage, 'freed'), 0);
  const measuring = GROUP_IDS.filter(id => usage[id] === undefined).length;
  const anyFreeable = ITEMS.some(item => sum(item, usage, 'freed') > 0);
  const label = total ? `Liberar ${bytesText(total)}` : 'Liberar espaço';
  async function prune() {
    setConfirming(false); setBusy(true); setMessage(''); setFailures([]);
    try {
      const result = await invoke('cache.prune', { groups: picked.flatMap(item => item.groups) }) as Result;
      setMessage(`${bytesText(result.bytesFreed)} liberados.`);
      setFailures(result.failed.map(item => `${nameOf(item.group)}: ${item.name} continua ocupando espaço porque ${reasonOf(item.code)} (${item.code}).`));
      setReload(count => count + 1);
    } catch (error) { setFailures([explain(error)]); }
    finally { setBusy(false); }
  }
  const choose = (id: string, on: boolean) => setChosen(current => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; });
  const measureAgain = () => setReload(count => count + 1);
  return { opened, open: () => { setOpened(true); measureAgain(); }, measureAgain, usage, chosen, choose, confirming, setConfirming, busy, message, failures, holders, names, kept, installing, picked, total, measuring, anyFreeable, label, prune };
}
