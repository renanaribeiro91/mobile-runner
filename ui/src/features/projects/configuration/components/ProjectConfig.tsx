import { invoke } from '../../../../shared/runner/model/runner';
import { useEffect, useRef, useState } from 'react';
import { BusyText, useBusy } from '../../../../shared/feedback/components/busy';
import { Skeleton } from '../../../../shared/feedback/components/skeleton';
import { errorOf, messageFor } from '../../../../shared/runner/model/runner-error';
import type { ContractView } from '../types/contract-model.types';
import type { Selection } from '../../detail/types/use-project-version.types';
import { useTabIndent } from '../hooks/use-tab-indent';
import { syntaxPosition } from '../model/json-syntax';

const format = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const initialText = (view: ContractView) => view.contract ? format(view.contract) : view.text ?? format(view.draft?.contract ?? {});

export function ProjectConfig({ view, failure, loading, selection, onSaved, onHowTo }: { view: ContractView | null; failure: string; loading: boolean; selection: Selection | null;
  onSaved(): Promise<void>; onHowTo(): void }) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [focused, setFocused] = useState(false);
  const { busy, run } = useBusy();
  const indent = useTabIndent(text, setText, Boolean(view?.editable));
  const original = view ? initialText(view) : '';
  const base = useRef('');
  // A re-read replaces the text only when nothing was edited; edits in progress stay.
  useEffect(() => { setText(current => current === base.current ? original : current); base.current = original; }, [original]);
  // The confirmation of a save outlives the re-read it causes; it goes away only when another project or branch is shown.
  useEffect(() => { setMessage(''); setFailed(false); }, [view?.repositoryId, view?.version.branch]);
  if (failure) return <p role="alert">{failure}</p>;
  if (loading || !view) return <Skeleton label="Lendo a configuração…" />;

  const editable = view.editable;
  const dirty = text !== original;
  const creating = !view.present;
  async function save() {
    let contract: unknown;
    try { contract = JSON.parse(text); }
    catch (error) {
      const { line, column } = syntaxPosition(text, error);
      setFailed(true); setMessage(`Linha ${line}, coluna ${column}: o arquivo não é um JSON válido.`);
      return;
    }
    try {
      const saved = await invoke('contract.save', { repositoryId: view!.repositoryId, ...selection, contract }) as { branch: string; missingScripts: string[] };
      setFailed(false); base.current = text;
      setMessage(`Salvo em .mobile-runner.json da branch ${saved.branch}. Faça o commit quando quiser.${saved.missingScripts.length ? ` Scripts que não existem nesta versão: ${saved.missingScripts.join(', ')}.` : ''}`);
      await onSaved();
    } catch (error) {
      const { code, problem } = errorOf(error);
      setFailed(true);
      setMessage(problem ? problem.replace(/^Linha \d+,?\s*/, '') : messageFor(code));
    }
  }
  const lines = text.split('\n').length;
  return <div className="block project-config">
    {view.invalid && <div className="notice" data-tone="warn" role="status">{view.invalid.message}</div>}
    {creating && <p>Esta branch não tem configuração.</p>}
    {!editable && <p className="hint">Somente leitura. Para editar, deixe a pasta do projeto na branch {view.version.branch}.</p>}
    <div className="config-head"><label htmlFor="config-json">{creating ? 'Modelo para começar' : 'Arquivo do projeto'}</label>
      <button type="button" className="link" onClick={onHowTo}>Como configurar</button></div>
    <textarea id="config-json" className="json-editor" aria-label="Arquivo .mobile-runner.json" spellCheck={false} readOnly={!editable} value={text}
      rows={Math.max(24, lines + 1)} onChange={event => { setText(event.target.value); setMessage(''); }} aria-describedby={editable ? 'config-json-hint' : undefined}
      onKeyDown={indent.onKeyDown} onFocus={() => setFocused(true)} onBlur={() => { indent.release(); setFocused(false); }} />
    {editable && focused && <p id="config-json-hint" className="hint">Tab recua o texto. Para sair do campo com o Tab, aperte Esc antes.</p>}
    {editable && <div className="actions">
      <button type="button" className="primary" disabled={busy || (!dirty && !creating)} aria-busy={busy} onClick={() => { void run(save); }}>
        <BusyText busy={busy} idle={creating ? 'Criar configuração' : 'Salvar no projeto'} working="Salvando…" /></button>
      {dirty && <button type="button" className="link" onClick={() => { setText(original); setMessage(''); }}>Desfazer alterações</button>}</div>}
    {message && <p role={failed ? 'alert' : 'status'} className={failed ? undefined : 'notice'} data-tone={failed ? undefined : 'ok'}>{message}</p>}
  </div>;
}
