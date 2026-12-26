import { useState } from 'react';
import { BusyText } from '../../../../shared/feedback/components/BusyText';
import { Skeleton } from '../../../../shared/feedback/components/Skeleton';
import type { ContractView } from '../types/contract-model.types';
import type { Selection } from '../../detail/types/use-project-version.types';
import { useContractDraft } from '../hooks/use-contract-draft';
import { useTabIndent } from '../hooks/use-tab-indent';

export function ProjectConfig({ view, failure, loading, selection, onSaved, onHowTo }: { view: ContractView | null; failure: string; loading: boolean; selection: Selection | null;
  onSaved(): Promise<void>; onHowTo(): void }) {
  const [focused, setFocused] = useState(false);
  const { text, original, change, note, busy, save } = useContractDraft(view, selection, onSaved);
  const indent = useTabIndent(text, change, Boolean(view?.editable));
  if (failure) return <p role="alert">{failure}</p>;
  if (loading || !view) return <Skeleton label="Lendo a configuração…" />;

  const editable = view.editable;
  const dirty = text !== original;
  const creating = !view.present;
  const lines = text.split('\n').length;
  return <div className="block project-config">
    {view.invalid && <div className="notice" data-tone="warn" role="status">{view.invalid.message}</div>}
    {creating && <p>Esta branch não tem configuração.</p>}
    {!editable && <p className="hint">Somente leitura. Para editar, deixe a pasta do projeto na branch {view.version.branch}.</p>}
    <div className="config-head"><label htmlFor="config-json">{creating ? 'Modelo para começar' : 'Arquivo do projeto'}</label>
      <button type="button" className="link" onClick={onHowTo}>Como configurar</button></div>
    <textarea id="config-json" className="json-editor" aria-label="Arquivo .mobile-runner.json" spellCheck={false} readOnly={!editable} value={text}
      rows={Math.max(24, lines + 1)} onChange={event => change(event.target.value)} aria-describedby={editable ? 'config-json-hint' : undefined}
      onKeyDown={indent.onKeyDown} onFocus={() => setFocused(true)} onBlur={() => { indent.release(); setFocused(false); }} />
    {editable && focused && <p id="config-json-hint" className="hint">Tab recua o texto. Para sair do campo com o Tab, aperte Esc antes.</p>}
    {editable && <div className="actions">
      <button type="button" className="primary" disabled={busy || (!dirty && !creating)} aria-busy={busy} onClick={() => { void save(); }}>
        <BusyText busy={busy} idle={creating ? 'Criar configuração' : 'Salvar no projeto'} working="Salvando…" /></button>
      {dirty && <button type="button" className="link" onClick={() => change(original)}>Desfazer alterações</button>}</div>}
    {note && <p role={note.failed ? 'alert' : 'status'} className={note.failed ? undefined : 'notice'} data-tone={note.failed ? undefined : 'ok'}>{note.text}</p>}
  </div>;
}
