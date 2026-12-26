import { useCallback, useState } from 'react';
import { Plus, RotateCw } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { invoke } from '../../../../../shared/runner/model/runner';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { TabNotice } from '../../../workspace/tabs/components/TabNotice';
import { StorageEditForm } from '../../edit/components/StorageEditForm';
import { useStorageEdit } from '../../edit/hooks/use-storage-edit';
import { StorageQuery } from '../../query/components/StorageQuery';
import { StorageTree } from '../../tree/components/StorageTree';
import { useStorageTree } from '../../tree/hooks/use-storage-tree';
import { useStoragePage } from '../hooks/use-storage-page';
import type { Selection, StorageCall, StoragePlace } from '../types/storage.types';
import { StorageTable } from './StorageTable';

/** What the app keeps, in one tree: the page's storage (local, session, cookies) and its databases (IndexedDB in the page, SQLite files from the device, read only on a copy). */
export function StoragePanel({ sessionId, platform }: { sessionId: string; platform?: string }) {
  const [place, setPlace] = useState<StoragePlace>({ selection: { kind: 'local' }, offset: 0 });
  const [reads, setReads] = useState(0);
  const { selection, offset } = place;
  const reread = () => setReads(count => count + 1);
  const call: StorageCall = useCallback(payload => invoke('inspector.storage', { sessionId, ...payload }), [sessionId]);
  const { page, cookieNote, loading, problem, fail } = useStoragePage(call, place, reads);
  const tree = useStorageTree(call, reads, fail);
  const editor = useStorageEdit(call, selection.kind, reread);

  const choose = (next: Selection) => { editor.start(null); setPlace({ selection: next, offset: 0 }); };
  const readAll = () => { tree.closeAll(); reread(); };
  const editable = selection.kind === 'local' || selection.kind === 'session';
  const sqlite = selection.kind === 'sqlite' ? selection.database : undefined;
  return <div className="storage-panel">
    <StorageTree platform={platform} databases={tree.databases} open={tree.open} selection={selection} onToggle={tree.toggle} onChoose={choose} />
    <div className="storage-content">
      <div className="storage-bar"><button type="button" disabled={loading} onClick={readAll}><RotateCw size={iconSize.md} aria-hidden="true" />{loading ? 'Lendo…' : 'Atualizar'}</button>
        {editable && <button type="button" onClick={() => editor.start({ key: '', value: '' })}><Plus size={iconSize.md} aria-hidden="true" />Adicionar</button>}</div>
      {editable && editor.editing && <StorageEditForm editing={editor.editing} onChange={editor.change} onSave={() => { void editor.save(); }} onCancel={() => editor.start(null)} />}
      {editor.writeProblem && <SessionNotice tone="warn" title="Não foi possível gravar">{editor.writeProblem}</SessionNotice>}
      {sqlite && <StorageQuery database={sqlite} onRun={sql => choose({ kind: 'sqlite', database: sqlite, sql })} />}
      {cookieNote && selection.kind === 'cookies' && <SessionNotice tone="info" title="Alguns cookies não aparecem" testId="inspector-notice-storage-cookies">{cookieNote}</SessionNotice>}
      {problem && <TabNotice tab="storage" problem={problem} onRetry={readAll} />}
      {!problem && !page && !loading && <p className="hint">Escolha uma tabela{sqlite ? ' ou escreva uma consulta' : ''}.</p>}
      {page && <StorageTable page={page} offset={offset} editable={editable} onOffset={next => setPlace({ selection, offset: next })} onEdit={key => { void editor.edit(key); }} onRemove={key => { void editor.remove(key); }} />}
    </div>
  </div>;
}
