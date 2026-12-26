import { pathName } from '../../../../../../src/shared/domain/values/text/path-name.mjs';
import { invoke } from '../../../../shared/runner/model/runner';
import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { BusyText, useBusy } from '../../../../shared/feedback/components/busy';
import { Skeleton } from '../../../../shared/feedback/components/skeleton';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { Variable } from '../../configuration/types/contract-model.types';
import type { Selection } from '../../detail/types/use-project-version.types';

const call = <T,>(channel: string, payload: object = {}) => invoke(channel, payload) as Promise<T>;

/** `filled` is null when the vault could not be read: the row then says so instead of claiming it is empty. */
function VariableRow({ variable, scope, filled, open, onSaved }: { variable: Variable; scope: string; filled: boolean | null; open: boolean; onSaved: () => void }) {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [failure, setFailure] = useState('');
  const { busy, run } = useBusy();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { input.current?.scrollIntoView({ block: 'center' }); input.current?.focus(); } }, [open]);
  // The saved value is read only when the person asks to see it, and leaves the screen when hidden again.
  async function toggle() {
    if (shown) { setShown(false); if (value === saved) setValue(''); setSaved(null); return; }
    if (filled && !value) {
      try { const { value: current } = await call<{ value: string }>('secrets.reveal', { scope, key: variable.name }); setValue(current); setSaved(current); }
      catch (error) { setFailure(explain(error)); return; }
    }
    setShown(true);
  }
  async function save() {
    try { await call('secrets.set', { scope, key: variable.name, value }); setValue(''); setSaved(null); setShown(false); setFailure(''); onSaved(); }
    catch (error) { setFailure(explain(error)); }
  }
  return <li className="variable-row">
    <code>{variable.name}</code>
    <span className="state" data-state={filled === null ? 'warn' : filled ? 'ok' : variable.optional ? 'warn' : 'blocked'}>{filled === null ? 'Não foi possível ler' : filled ? 'Preenchida' : variable.optional ? 'Vazia, opcional' : 'Vazia'}</span>
    <span className="inline secret-input">
      <input ref={input} type={shown ? 'text' : 'password'} aria-label={`Valor de ${variable.name}`} placeholder={filled ? '••••••••' : 'Valor'} value={value} autoComplete="off" spellCheck={false} onChange={event => setValue(event.target.value)} />
      <button type="button" className="ghost" aria-label={shown ? `Ocultar valor de ${variable.name}` : `Mostrar valor de ${variable.name}`} aria-pressed={shown} onClick={() => { void toggle(); }}>
        {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>
      <button type="button" className="primary" disabled={busy || !value || value === saved} aria-busy={busy} aria-label={`Salvar ${variable.name}`} onClick={() => { void run(save); }}><BusyText busy={busy} idle="Salvar" working="Salvando…" /></button>
    </span>
    {failure && <span role="alert" className="row-alert">{failure}</span>}
  </li>;
}

/** The variables the version's file lists for one environment (already limited to where their scope applies); the values live in the Runner vault, never in the file. */
export function ProjectValues({ repositoryId, selection, variables, stage, focusKey }: { repositoryId: string; selection: Selection; variables: Variable[]; stage: string; focusKey?: string }) {
  const scope = `${repositoryId}/${stage}`;
  const [filled, setFilled] = useState<Set<string> | null>(null);
  const [failure, setFailure] = useState('');
  const [unreadable, setUnreadable] = useState(false);
  const [notice, setNotice] = useState('');
  const [exported, setExported] = useState('');
  const [undeclared, setUndeclared] = useState<string[]>([]);
  const importing = useBusy(), exporting = useBusy();
  const latest = useRef(scope);
  latest.current = scope;
  async function check() {
    const requested = scope;
    try {
      const { keys } = await call<{ keys: string[] }>('secrets.status', { scope });
      if (latest.current === requested) { setFilled(new Set(keys)); setUnreadable(false); setFailure(''); }
    } catch (error) { if (latest.current === requested) { setFilled(new Set()); setUnreadable(true); setFailure(explain(error)); } }
  }
// biome-ignore lint/correctness/useExhaustiveDependencies: scope identifica projeto e ambiente; check lê o scope atual.
  useEffect(() => { setFilled(null); setNotice(''); setExported(''); setUndeclared([]); void check(); }, [scope]);
  const mine = variables;
  async function importFile() {
    try {
      const [chosen] = (await call<{ paths: string[] }>('files.pick', { kind: 'file' })).paths;
      if (!chosen) return;
      const { imported, undeclared: extra } = await call<{ imported: string[]; undeclared: string[] }>('secrets.importEnv', { repositoryId, stage, ...selection, path: chosen });
      setUndeclared(extra); setExported(''); setFailure('');
      setNotice(imported.length ? `${imported.length === 1 ? '1 valor importado' : `${imported.length} valores importados`} de ${pathName(chosen)}.` : `${pathName(chosen)} não tem nenhuma variável deste ambiente.`);
      await check();
    } catch (error) { setFailure(explain(error)); }
  }
  async function exportFile() {
    try {
      const { file, count, skipped } = await call<{ file: string; count: number; skipped: string[] }>('secrets.exportEnv', { repositoryId, stage, ...selection });
      setNotice(''); setUndeclared([]); setFailure('');
      setExported(count ? `${count === 1 ? '1 valor exportado' : `${count} valores exportados`} para ${pathName(file)}.${skipped.length ? ` Não cabem num .env e ficaram de fora: ${skipped.join(', ')}.` : ''}` : 'Nenhuma variável deste ambiente tem valor para exportar.');
      if (count) await call('files.reveal', { path: file }).catch(() => {});
    } catch (error) { setFailure(explain(error)); }
  }
  return <div className="block">
    <div className="section-head values-head">
      <p className="hint">Os valores chegam aos scripts do projeto como variáveis de ambiente, como os segredos de um CI, e cada script lê do jeito da sua linguagem: process.env no Node, $NOME no shell, System.getenv no Gradle. Campos vazios não são enviados.</p>
      {mine.length > 0 && <div className="inline">
        <button type="button" title="Lê um arquivo NOME=valor (formato .env) e substitui os valores das variáveis que estão nele." disabled={importing.busy} aria-busy={importing.busy} onClick={() => { void importing.run(importFile); }}><BusyText busy={importing.busy} idle="Importar de arquivo" working="Importando…" /></button>
        <button type="button" title="Grava os valores preenchidos num arquivo NOME=valor (formato .env)." disabled={exporting.busy || (!filled?.size && !unreadable)} aria-busy={exporting.busy} onClick={() => { void exporting.run(exportFile); }}><BusyText busy={exporting.busy} idle="Exportar para arquivo" working="Exportando…" /></button>
      </div>}
    </div>
    {notice && <p role="status" className="notice" data-tone="ok">{notice}</p>}
    {exported && <p role="status" className="notice" data-tone="ok">{exported}</p>}
    {undeclared.length > 0 && <p role="status" className="notice" data-tone="warn">{undeclared.length === 1 ? 'Não chega ao projeto, porque ele não declara' : 'Não chegam ao projeto, porque ele não declara'}: {undeclared.join(', ')}. Se o projeto usa, declare em variables, na aba Configuração.</p>}
    {filled === null ? <Skeleton label="Verificando as variáveis…" />
      : mine.length === 0 ? <p className="hint">Este ambiente não usa variáveis.</p>
      : <ul className="rows" aria-label="Variáveis">{mine.map(variable => <VariableRow key={`${scope}/${variable.name}`} variable={variable} scope={scope} filled={unreadable ? null : filled.has(variable.name)} open={variable.name === focusKey} onSaved={() => { void check(); }} />)}</ul>}
    {failure && <p role="alert">{failure}</p>}
  </div>;
}
