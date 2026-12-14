import { Package, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Disclosure } from '../disclosure';
import { Hint } from '../hint';
import { errorOf, messageFor } from '../../runner-error';

type Note = { text: string; failed: boolean };
const none: Note = { text: '', failed: false };
const Message = ({ note }: { note: Note }) => note.failed ? <p role="alert">{note.text}</p> : <p aria-live="polite" className="hint">{note.text}</p>;
const tokenHint = <Hint label="token" text="O token fica guardado no cofre do sistema. Se o seu .npmrc já tem o token, não precisa informar." />;

/** Package server token and company certificate: the two things a pending tool item can ask for. */
export function AccessSettings({ prerequisites, onChanged }: { prerequisites: { id: string; status: string }[]; onChanged(): void }) {
  const [token, setToken] = useState('');
  const [savingToken, setSavingToken] = useState(false);
  const [tokenNote, setTokenNote] = useState<Note>(none);
  const [caFile, setCaFile] = useState('');
  const [caLoaded, setCaLoaded] = useState(false);
  const [savingCa, setSavingCa] = useState(false);
  const [caNote, setCaNote] = useState<Note>(none);
  const registry = prerequisites.find(item => item.id === 'registry');
  const needsCa = prerequisites.some(item => item.id === 'corporate-ca');

  useEffect(() => {
    let active = true;
    void window.runner.invoke('settings.get', {}).then(value => {
      if (active) { setCaFile((value as { corporateCaFile: string | null }).corporateCaFile ?? ''); setCaLoaded(true); }
    }).catch(error => { if (active) setCaNote({ text: messageFor(errorOf(error).code), failed: true }); });
    return () => { active = false; };
  }, []);

  async function saveToken() {
    if (savingToken) return;
    setSavingToken(true);
    try {
      await window.runner.invoke('secrets.set', { scope: 'registry/default', key: 'TOKEN', value: token });
      setTokenNote(none); onChanged();
    } catch (error) { setTokenNote({ text: messageFor(errorOf(error).code), failed: true }); }
    finally { setToken(''); setSavingToken(false); }
  }
  async function saveCa(choose: boolean) {
    if (savingCa) return;
    setSavingCa(true);
    try {
      const chosen = choose ? (await window.runner.invoke('files.pick', { kind: 'file' }) as { paths: string[] }).paths[0] : null;
      if (choose && !chosen) return;
      await window.runner.invoke('settings.set', { corporateCaFile: chosen });
      setCaFile(chosen ?? ''); setCaNote({ text: chosen ? 'Certificado salvo.' : 'Certificado removido.', failed: false }); onChanged();
    } catch (error) { setCaNote({ text: messageFor(errorOf(error).code), failed: true }); }
    finally { setSavingCa(false); }
  }

  // Shown only while the package server still needs a token: a working one is not something to configure.
  const needsToken = registry !== undefined && registry.status !== 'ok';
  return <>
    {needsToken && <Disclosure icon={Package} summaryId="registry-title" summary="Download das dependências (npm)" openWhen>
      <div className="field"><div className="inline"><label htmlFor="registry-token">Token</label>{tokenHint}</div>
        <div className="inline"><input id="registry-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} />
          <button type="button" disabled={!token || savingToken} aria-busy={savingToken} onClick={() => { void saveToken(); }}>{savingToken ? 'Salvando…' : 'Salvar token'}</button></div></div>
      <Message note={tokenNote} />
    </Disclosure>}
    {(caFile || needsCa) && <Disclosure icon={ShieldCheck} summaryId="certificate-title" summary="Certificado da empresa" openWhen={needsCa}>
      <p className="hint">Este computador não reconhece o certificado do registro npm. Escolha o arquivo que a TI fornece.</p>
      {caFile && <p>Arquivo em uso: <strong>{caFile.split(/[\\/]/).pop()}</strong></p>}
      <div className="actions"><button type="button" id="registry-ca" disabled={!caLoaded || savingCa} aria-busy={savingCa} onClick={() => { void saveCa(true); }}>{savingCa ? 'Salvando…' : caFile ? 'Trocar arquivo' : 'Escolher arquivo'}</button>
        {caFile && <button type="button" disabled={savingCa} onClick={() => { void saveCa(false); }}>Remover</button>}</div>
      <Message note={caNote} />
    </Disclosure>}
  </>;
}
