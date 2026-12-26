import { useCallback, useEffect, useState } from 'react';
import { Play, Plus, RotateCw } from 'lucide-react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { TabNotice, problemOf } from '../../../workspace/tabs/components/TabNotice';
import type { TabProblem } from '../../../workspace/tabs/types/tab-notice.types';
import { StorageEditForm } from '../../edit/components/StorageEditForm';
import { StorageTable } from './StorageTable';
import { StorageTree } from '../../tree/components/StorageTree';
import { readPage } from '../model/storage-page';
import type { Page, Selection, StorageCall } from '../types/storage.types';
import { useStorageEdit } from '../../edit/hooks/use-storage-edit';
import { useStorageTree } from '../../tree/hooks/use-storage-tree';

/** What the app keeps, in one tree: the page's storage (local, session, cookies) and its databases (IndexedDB in the page, SQLite files from the device, read only on a copy). */
export function StoragePanel({ sessionId, platform }: { sessionId: string; platform?: string }) {
  const [selection, setSelection] = useState<Selection>({ kind: 'local' });
  const [offset, setOffset] = useState(0);
  const [sql, setSql] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const [cookieNote, setCookieNote] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [reads, setReads] = useState(0);
  const reread = () => setReads(count => count + 1);
  const call: StorageCall = useCallback(payload => invoke('inspector.storage', { sessionId, ...payload }), [sessionId]);
  const tree = useStorageTree(call, reads, failure => setProblem(problemOf(failure)));
  const editor = useStorageEdit(call, selection.kind, reread);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `reads` pede a mesma leitura de novo.
  useEffect(() => {
    let live = true;
    setProblem(null); setLoading(true);
    readPage(call, selection, offset)
      .then(result => { if (live) { setPage(result.page); setCookieNote(result.cookieNote); } }, failure => { if (live) { setPage(null); setProblem(problemOf(failure)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [call, selection, offset, reads]);

  const choose = (next: Selection) => { setOffset(0); editor.start(null); setSelection(next); };
  const readAll = () => { tree.closeAll(); reread(); };
  const editable = selection.kind === 'local' || selection.kind === 'session';
  const sqliteSelected = selection.kind === 'sqlite' && selection.database;
  return <div className="storage-panel">
    <StorageTree platform={platform} databases={tree.databases} open={tree.open} selection={selection} onToggle={tree.toggle} onChoose={choose} />
    <div className="storage-content">
      <div className="storage-bar"><button type="button" disabled={loading} onClick={readAll}><RotateCw size={iconSize.md} aria-hidden="true" />{loading ? 'Lendo…' : 'Atualizar'}</button>
        {editable && <button type="button" onClick={() => editor.start({ key: '', value: '' })}><Plus size={iconSize.md} aria-hidden="true" />Adicionar</button>}</div>
      {editable && editor.editing && <StorageEditForm editing={editor.editing} onChange={editor.change} onSave={() => { void editor.save(); }} onCancel={() => editor.start(null)} />}
      {editor.writeProblem && <SessionNotice tone="warn" title="Não foi possível gravar">{editor.writeProblem}</SessionNotice>}
      {sqliteSelected && <form className="storage-query" onSubmit={event => { event.preventDefault(); if (sql.trim()) choose({ kind: 'sqlite', database: selection.database, sql }); }}>
        <input type="text" aria-label="Consulta SELECT" placeholder={`SELECT * FROM tabela  ·  ${selection.database}`} value={sql} onChange={event => setSql(event.target.value)} />
        <button type="submit"><Play size={iconSize.md} aria-hidden="true" />Executar</button>
      </form>}
      {cookieNote && selection.kind === 'cookies' && <SessionNotice tone="info" title="Alguns cookies não aparecem" testId="inspector-notice-storage-cookies">{cookieNote}</SessionNotice>}
      {problem && <TabNotice tab="storage" problem={problem} onRetry={readAll} />}
      {!problem && !page && !loading && <p className="hint">Escolha uma tabela{sqliteSelected ? ' ou escreva uma consulta' : ''}.</p>}
      {page && <StorageTable page={page} offset={offset} editable={editable} onOffset={setOffset} onEdit={key => { void editor.edit(key); }} onRemove={key => { void editor.remove(key); }} />}
    </div>
  </div>;
}
