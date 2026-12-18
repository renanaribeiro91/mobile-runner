import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Cookie, Database, HardDrive, Play, RotateCw, Table2, Timer } from 'lucide-react';
import { iconSize } from '../icons';
import { explain } from '../../runner-error';
import { TabNotice, problemOf, type TabProblem } from './TabNotice';
import { DataTree, holdsData } from './ValueTree';
import { SessionNotice } from './SessionNotice';
import { inspectorLimits } from '../../../../src/domain/inspector-text.mjs';

type Kind = 'local' | 'session' | 'cookies' | 'indexeddb' | 'sqlite';
type Selection = { kind: Kind; database?: string; table?: string; sql?: string };
type Table = { name: string; rows?: number };
type Page = { columns: string[]; rows: Record<string, unknown>[]; offset: number; more: boolean };
type Databases = { names: string[]; problem?: string };
const PAGE = 100;
const flat: [Kind, string, typeof HardDrive][] = [['local', 'localStorage', HardDrive], ['session', 'sessionStorage', Timer], ['cookies', 'Cookies', Cookie]];
const groups: [Kind, string, typeof HardDrive][] = [['indexeddb', 'IndexedDB', Database], ['sqlite', 'SQLite', Database]];
const cell = (value: unknown) => value === null ? 'NULL' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const keyOf = (kind: Kind, database: string) => `${kind}\n${database}`;

/** What the app keeps, in one tree: the page's storage (local, session, cookies) and its databases (IndexedDB in the page, SQLite files from the device, read only on a copy). */
export function StoragePanel({ sessionId, platform }: { sessionId: string; platform?: string }) {
  const limits = inspectorLimits(platform);
  const [databases, setDatabases] = useState<Partial<Record<Kind, Databases>>>({});
  const [open, setOpen] = useState<Record<string, Table[]>>({});
  const [selection, setSelection] = useState<Selection>({ kind: 'local' });
  const [offset, setOffset] = useState(0);
  const [sql, setSql] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [reads, setReads] = useState(0);
  const [cookieNote, setCookieNote] = useState<string | null>(null);
  const call = useCallback((payload: Record<string, unknown>) => window.runner.invoke('inspector.storage', { sessionId, ...payload }) as Promise<any>, [sessionId]);
  const reasonOf = (failure: unknown) => explain(failure);

  useEffect(() => {
    for (const [kind] of groups) call({ kind, action: 'databases' }).then(
      result => setDatabases(current => ({ ...current, [kind]: { names: result.databases.map((item: { name: string }) => item.name) } })),
      failure => setDatabases(current => ({ ...current, [kind]: { names: [], problem: reasonOf(failure) } })));
  }, [call, reads]);

  useEffect(() => {
    let live = true;
    const { kind, database, table, sql: query } = selection;
    setProblem(null); setLoading(true);
    const done = (next: Page | null) => { if (live) { setPage(next); setLoading(false); } };
    const fail = (failure: unknown) => { if (live) { setProblem(problemOf(failure)); done(null); } };
    if (kind === 'indexeddb' || kind === 'sqlite') {
      if (!table && !query) done(null);
      else call({ kind, action: 'query', database, limit: PAGE, offset, ...(table ? { table } : { sql: query }) }).then(result => done(kind === 'indexeddb' ? { ...result, columns: ['Chave', 'Valor'], rows: result.rows.map((row: { key: unknown; value: unknown }) => ({ Chave: row.key, Valor: row.value })) } : result), fail);
    } else call({ kind }).then(result => {
      const items = result.items as Record<string, unknown>[];
      if (kind === 'cookies' && live) setCookieNote(typeof result.note === 'string' ? result.note : null);
      done(kind === 'cookies'
        ? { columns: ['Nome', 'Valor', 'Domínio', 'Caminho'], rows: items.map(item => ({ Nome: item.name, Valor: item.value, Domínio: item.domain ?? '', Caminho: item.path ?? '' })), offset: 0, more: false }
        : { columns: ['Chave', 'Valor'], rows: items.map(item => ({ Chave: item.key, Valor: item.value })), offset: 0, more: false });
    }, fail);
    return () => { live = false; };
  }, [call, selection, offset, reads]);

  const choose = (next: Selection) => { setOffset(0); setSelection(next); };
  const toggle = (kind: Kind, database: string) => {
    const key = keyOf(kind, database);
    if (open[key]) { setOpen(({ [key]: _closed, ...rest }) => rest); return; }
    call({ kind, action: 'schema', database }).then(result => setOpen(current => ({ ...current, [key]: result.tables })), failure => setProblem(problemOf(failure)));
  };
  const sqliteSelected = selection.kind === 'sqlite' && selection.database;

  return <div className="storage-panel">
    <div className="storage-tree">
      <ul aria-label="O que o app guarda">
        {flat.map(([kind, label, Icon]) => <li key={kind}><button type="button" aria-pressed={selection.kind === kind} onClick={() => choose({ kind })}><Icon size={iconSize.sm} aria-hidden="true" />{label}</button></li>)}
        {/* SQLite is listed when there is a database or a reason it cannot be read; a browser or an app without one says nothing instead of "none". */}
        {groups.filter(([kind]) => kind !== 'sqlite' || databases.sqlite?.names.length || databases.sqlite?.problem || limits.sqlite).map(([kind, label, Icon]) => <li key={kind} className="storage-group">
          <span><Icon size={iconSize.sm} aria-hidden="true" />{label}</span>
          {kind === 'sqlite' && limits.sqlite && <p className="hint">{limits.sqlite}</p>}
          {!(kind === 'sqlite' && limits.sqlite) && databases[kind]?.problem && <p className="hint">{databases[kind]?.problem}</p>}
          {!(kind === 'sqlite' && limits.sqlite) && databases[kind] && !databases[kind]?.problem && !databases[kind]?.names.length && <p className="hint">Nenhum banco encontrado neste app.</p>}
          <ul>{databases[kind]?.names.map(name => {
            const tables = open[keyOf(kind, name)];
            return <li key={name}>
              <button type="button" aria-expanded={Boolean(tables)} onClick={() => toggle(kind, name)}><ChevronRight size={iconSize.sm} aria-hidden="true" />{name}</button>
              {tables && <ul>{tables.map(table => <li key={table.name}><button type="button" aria-pressed={selection.database === name && selection.table === table.name && selection.kind === kind} onClick={() => choose({ kind, database: name, table: table.name })}><Table2 size={iconSize.sm} aria-hidden="true" />{table.name}{table.rows !== undefined && <span className="count">{table.rows}</span>}</button></li>)}</ul>}
            </li>;
          })}</ul>
        </li>)}
      </ul>
    </div>
    <div className="storage-content">
      <div className="storage-bar"><button type="button" disabled={loading} onClick={() => { setOpen({}); setReads(count => count + 1); }}><RotateCw size={iconSize.md} aria-hidden="true" />{loading ? 'Lendo…' : 'Atualizar'}</button></div>
      {sqliteSelected && <form className="storage-query" onSubmit={event => { event.preventDefault(); if (sql.trim()) choose({ kind: 'sqlite', database: selection.database, sql }); }}>
        <input type="text" aria-label="Consulta SELECT" placeholder={`SELECT * FROM tabela  ·  ${selection.database}`} value={sql} onChange={event => setSql(event.target.value)} />
        <button type="submit"><Play size={iconSize.md} aria-hidden="true" />Executar</button>
      </form>}
      {cookieNote && selection.kind === 'cookies' && <SessionNotice tone="info" title="Alguns cookies não aparecem" testId="inspector-notice-storage-cookies">{cookieNote}</SessionNotice>}
      {problem && <TabNotice tab="storage" problem={problem} onRetry={() => { setOpen({}); setReads(count => count + 1); }} />}
      {!problem && !page && !loading && <p className="hint">Escolha uma tabela{sqliteSelected ? ' ou escreva uma consulta' : ''}.</p>}
      {page && <>
        <div className="storage-scroll">
          <table><thead><tr>{page.columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{page.rows.map((row, index) => <tr key={`${offset}-${index}`}>{page.columns.map(name => holdsData(row[name]) ? <td key={name} className="storage-data"><DataTree value={row[name]} /></td> : <td key={name} title={cell(row[name])}>{cell(row[name])}</td>)}</tr>)}</tbody></table>
          {!page.rows.length && <p className="hint">Sem linhas.</p>}
        </div>
        {(offset > 0 || page.more) && <div className="storage-pager"><span>{`Linhas ${page.offset + 1} a ${page.offset + page.rows.length}`}</span>
          <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Anteriores</button>
          <button type="button" disabled={!page.more} onClick={() => setOffset(offset + PAGE)}>Próximas</button></div>}
      </>}
    </div>
  </div>;
}
