import { invoke } from '../../../../shared/runner/model/runner';
import { Package } from 'lucide-react';
import { useState } from 'react';
import { Disclosure } from '../../../../shared/text/components/Disclosure';
import { Hint } from '../../../../shared/text/components/Hint';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { Note } from '../types/access-settings.types';
import { none } from '../constants/access-note.constants';
import { NoteMessage } from './NoteMessage';
import { DEPENDENCY_DOWNLOAD } from '../../../../../../src/contexts/toolchain/domain/check-copy.constants.mjs';

const tokenHint = <Hint label="token" text="O token fica guardado no cofre do sistema. Se o seu .npmrc já tem o token, não precisa informar." />;

/** The package server token: the one access the Runner keeps. A company certificate is the computer's, so it is only reported in the checks. */
export function AccessSettings({ prerequisites, onChanged }: { prerequisites: { id: string; status: string; optional?: boolean }[]; onChanged(): void }) {
  const [token, setToken] = useState('');
  const [savingToken, setSavingToken] = useState(false);
  const [tokenNote, setTokenNote] = useState<Note>(none);
  const registry = prerequisites.find(item => item.id === 'registry');

  async function saveToken() {
    if (savingToken) return;
    setSavingToken(true);
    try {
      await invoke('secrets.set', { scope: 'registry/default', key: 'TOKEN', value: token });
      setTokenNote(none); onChanged();
    } catch (error) { setTokenNote({ text: explain(error), failed: true }); }
    finally { setToken(''); setSavingToken(false); }
  }

  // Always there, so a token that changed can be replaced; open only while one is owed.
  const hasToken = registry?.status === 'ok';
  return <>
    {registry && <Disclosure icon={Package} summaryId="registry-title" summary={DEPENDENCY_DOWNLOAD} openWhen={!hasToken && !registry.optional}>
      <p className="hint">{hasToken ? 'Token encontrado. Para trocar, informe o novo abaixo.' : 'Nenhum token encontrado. Só é necessário se as dependências vêm de um endereço privado.'}</p>
      <div className="field"><div className="inline"><label htmlFor="registry-token">{hasToken ? 'Novo token' : 'Token'}</label>{tokenHint}</div>
        <div className="inline"><input id="registry-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} />
          <button type="button" disabled={!token || savingToken} aria-busy={savingToken} onClick={() => { void saveToken(); }}>{savingToken ? 'Salvando…' : 'Salvar token'}</button></div></div>
      <NoteMessage note={tokenNote} />
    </Disclosure>}
  </>;
}
