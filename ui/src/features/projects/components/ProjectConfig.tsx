import { invoke } from '../../../shared/runner/runner';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BusyText, useBusy } from '../../../shared/components/busy';
import { Skeleton } from '../../../shared/components/skeleton';
import { errorOf, messageFor } from '../../../shared/runner/runner-error';
import type { ContractView } from '../model/contract-model.types';
import type { Selection } from '../model/use-project-version.types';

const format = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const initialText = (view: ContractView) => view.contract ? format(view.contract) : view.text ?? format(view.draft?.contract ?? {});

/** "Linha N, coluna M" of a JSON.parse failure, from the position the engine reports. */
function syntaxPosition(text: string, error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const explicit = /line (\d+) column (\d+)/.exec(message);
  if (explicit) return { line: Number(explicit[1]), column: Number(explicit[2]) };
  const position = Number(/position (\d+)/.exec(message)?.[1] ?? text.length);
  const before = text.slice(0, position).split('\n');
  return { line: before.length, column: before[before.length - 1].length + 1 };
}

export function ProjectConfig({ view, failure, loading, selection, onSaved, onHowTo }: { view: ContractView | null; failure: string; loading: boolean; selection: Selection | null;
  onSaved(): Promise<void>; onHowTo(): void }) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [focused, setFocused] = useState(false);
  const { busy, run } = useBusy();
  const editor = useRef<HTMLTextAreaElement>(null);
  const tabFree = useRef(false);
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
  function tab(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') { tabFree.current = true; return; }
    if (event.key !== 'Tab' || event.shiftKey || !editable || tabFree.current) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    setText(`${text.slice(0, selectionStart)}  ${text.slice(selectionEnd)}`);
    requestAnimationFrame(() => editor.current?.setSelectionRange(selectionStart + 2, selectionStart + 2));
  }
  const lines = text.split('\n').length;
  return <div className="block project-config">
    {view.invalid && <div className="notice" data-tone="warn" role="status">{view.invalid.message}</div>}
    {creating && <p>Esta branch não tem configuração.</p>}
    {!editable && <p className="hint">Somente leitura. Para editar, deixe a pasta do projeto na branch {view.version.branch}.</p>}
    <div className="config-head"><label htmlFor="config-json">{creating ? 'Modelo para começar' : 'Arquivo do projeto'}</label>
      <button type="button" className="link" onClick={onHowTo}>Como configurar</button></div>
    <textarea id="config-json" ref={editor} className="json-editor" aria-label="Arquivo .mobile-runner.json" spellCheck={false} readOnly={!editable} value={text}
      rows={Math.max(24, lines + 1)} onChange={event => { setText(event.target.value); setMessage(''); }} aria-describedby={editable ? 'config-json-hint' : undefined}
      onKeyDown={tab} onFocus={() => setFocused(true)} onBlur={() => { tabFree.current = false; setFocused(false); }} />
    {editable && focused && <p id="config-json-hint" className="hint">Tab recua o texto. Para sair do campo com o Tab, aperte Esc antes.</p>}
    {editable && <div className="actions">
      <button type="button" className="primary" disabled={busy || (!dirty && !creating)} aria-busy={busy} onClick={() => { void run(save); }}>
        <BusyText busy={busy} idle={creating ? 'Criar configuração' : 'Salvar no projeto'} working="Salvando…" /></button>
      {dirty && <button type="button" className="link" onClick={() => { setText(original); setMessage(''); }}>Desfazer alterações</button>}</div>}
    {message && <p role={failed ? 'alert' : 'status'} className={failed ? undefined : 'notice'} data-tone={failed ? undefined : 'ok'}>{message}</p>}
  </div>;
}
