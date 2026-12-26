import { useState } from 'react';
import { useBusy } from '../../../../shared/feedback/hooks/use-busy';
import { ask } from '../../../../shared/runner/model/runner';
import { errorOf, messageFor } from '../../../../shared/runner/model/runner-error';
import type { Selection } from '../../detail/types/use-project-version.types';
import { initialText } from '../model/contract-text';
import { parseContract } from '../model/json-syntax';
import type { ContractNote, ContractView } from '../types/contract-model.types';

/** The project's file while it is edited: what is typed, what is said about it and the save. */
export function useContractDraft(view: ContractView | null, selection: Selection | null, onSaved: () => Promise<void>) {
  const original = view ? initialText(view) : '';
  const [draft, setDraft] = useState({ read: original, text: original, saved: null as string | null });
  const [note, setNote] = useState<ContractNote | null>(null);
  const { busy, run } = useBusy();
  // A re-read replaces the text only when nothing was edited since it was read or saved; edits in progress stay.
  if (draft.read !== original) setDraft({ read: original, saved: null, text: draft.text === draft.read || draft.text === draft.saved ? original : draft.text });
  const branch = `${view?.repositoryId}\0${view?.version.branch}`;
  async function save() {
    if (!view) return;
    const { text } = draft;
    const say = (failed: boolean, message: string) => setNote({ branch, failed, text: message });
    const parsed = parseContract(text);
    if (parsed.problem) { say(true, parsed.problem); return; }
    try {
      const saved = await ask<{ branch: string; missingScripts: string[] }>('contract.save', { repositoryId: view.repositoryId, ...selection, contract: parsed.contract });
      setDraft(current => ({ ...current, saved: text }));
      say(false, `Salvo em .mobile-runner.json da branch ${saved.branch}. Faça o commit quando quiser.${saved.missingScripts.length ? ` Scripts que não existem nesta versão: ${saved.missingScripts.join(', ')}.` : ''}`);
      await onSaved();
    } catch (error) {
      const { code, problem } = errorOf(error);
      say(true, problem ? problem.replace(/^Linha \d+,?\s*/, '') : messageFor(code));
    }
  }
  // The confirmation of a save outlives the re-read it causes; it goes away only when another project or branch is shown.
  return { text: draft.text, original, note: note?.branch === branch ? note : null, busy, change: (text: string) => { setDraft(current => ({ ...current, text })); setNote(null); }, save: () => run(save) };
}
