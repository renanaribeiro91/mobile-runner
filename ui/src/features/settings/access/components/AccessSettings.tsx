import { invoke } from '../../../../shared/runner/model/runner';
import { Package } from 'lucide-react';
import { useState } from 'react';
import { Disclosure } from '../../../../shared/text/components/disclosure';
import { Hint } from '../../../../shared/text/components/hint';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { Note } from '../types/access-settings.types';

const none: Note = { text: '', failed: false };
const Message = ({ note }: { note: Note }) => note.failed ? <p role="alert">{note.text}</p> : <p aria-live="polite" className="hint">{note.text}</p>;
const tokenHint = <Hint label="token" text="O token fica guardado no cofre do sistema. Se o seu .npmrc já tem o token, não precisa informar." />;

/** The package server token: the one access the Runner keeps. A company certificate is the computer's, so it is only reported in the checks. */
export function AccessSettings({ prerequisites, onChanged }: { prerequisites: { id: string; status: string }[]; onChanged(): void }) {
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

  // Always there, so a token that changed can be replaced; open only while none is found.
  const hasToken = registry?.status === 'ok';
  return <>
    {registry && <Disclosure icon={Package} summaryId="registry-title" summary="Download das dependências (npm)" openWhen={!hasToken}>
      <p className="hint">{hasToken ? 'Token encontrado. Para trocar, informe o novo abaixo.' : 'Nenhum token encontrado. Só é necessário se as dependências vêm de um endereço privado.'}</p>
      <div className="field"><div className="inline"><label htmlFor="registry-token">{hasToken ? 'Novo token' : 'Token'}</label>{tokenHint}</div>
        <div className="inline"><input id="registry-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} />
          <button type="button" disabled={!token || savingToken} aria-busy={savingToken} onClick={() => { void saveToken(); }}>{savingToken ? 'Salvando…' : 'Salvar token'}</button></div></div>
      <Message note={tokenNote} />
    </Disclosure>}
  </>;
}
