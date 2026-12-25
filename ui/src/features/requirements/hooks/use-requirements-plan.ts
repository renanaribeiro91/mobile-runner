import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../shared/runner/runner';
import { explain } from '../../../shared/runner/runner-error';
import type { PlanItem } from '../model/project-requirements.types';

type Query = { repositoryId: string; stage: string; platform: string; variant: string; selection: { sourceMode: 'local' | 'ref'; ref?: string } };

/** What `session.plan` says about one combination, read again when it changes, when the screen is asked for (`focus`) and when the window or the network comes back. */
export function useRequirementsPlan({ repositoryId, stage, platform, variant, selection }: Query, { skip, focus }: { skip: boolean; focus: unknown }) {
  const [items, setItems] = useState<PlanItem[] | null>(null), [failure, setFailure] = useState('');
  const latest = useRef(0);
  async function verify(fresh = false) {
    const request = ++latest.current;
    setFailure('');
    try {
      const plan = await invoke('session.plan', { repositoryId, stage, platform, variant, ...selection, ...(fresh ? { fresh: true } : {}) }) as { items?: PlanItem[] };
      if (request === latest.current) setItems(plan.items ?? []);
    } catch (error) { if (request === latest.current) setFailure(explain(error)); }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus refaz a verificação ao voltar para a tela; verify lê os mesmos valores da lista.
  useEffect(() => { if (!skip) void verify(); }, [repositoryId, stage, platform, variant, focus, skip, selection.sourceMode, selection.ref]);
  // The machine changes while the screen stays open (VPN on, space freed): coming back to the window or the network re-reads the plan.
  // biome-ignore lint/correctness/useExhaustiveDependencies: verify lê os mesmos valores da lista acima.
  useEffect(() => {
    if (skip) return;
    // Coming back to the window re-reads the plan with what is kept; only a click asks for fresh answers.
    const again = () => { void verify(); };
    window.addEventListener('focus', again); window.addEventListener('online', again);
    return () => { window.removeEventListener('focus', again); window.removeEventListener('online', again); };
  }, [repositoryId, stage, platform, variant, skip, selection.sourceMode, selection.ref]);
  return { items, failure, verify };
}
