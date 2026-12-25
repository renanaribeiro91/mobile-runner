import { useState } from 'react';
import { History } from 'lucide-react';
import { ConfirmDialog } from '../../../../shared/components/confirm';
import { SelectionBar } from './SelectionBar';
import type { RowView } from '../../workspace/components/SessionFacts';
import { SessionHead, SessionRow } from './SessionRow';
import { searchRows } from '../model/session-rows';

const HISTORY_PAGE = 50;
type Props = { visible: boolean; rows: RowView[]; selectedId: string; pick: (id: string) => void; isInstall: (id: string) => boolean; removing: boolean; onRemove: (ids: string[]) => Promise<boolean> };

const removeTitle = (sessions: number, installs: number) => sessions && installs ? `Excluir ${sessions + installs} itens?`
  : installs ? (installs > 1 ? `Excluir ${installs} instalações?` : 'Excluir esta instalação?') : sessions > 1 ? `Excluir ${sessions} sessões?` : 'Excluir esta sessão?';

/** What ended, to find again, open or delete. Out of sight while an item is open, it keeps the search and what was chosen. */
export function SessionHistory({ visible, rows, selectedId, pick, isInstall, removing, onRemove }: Props) {
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(HISTORY_PAGE);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const found = searchRows(rows, search);
  const chosen = found.filter(row => checked.has(row.id));
  const installs = chosen.filter(row => isInstall(row.id)).length, sessions = chosen.length - installs;
  const toggle = (id: string) => setChecked(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  async function remove() {
    setConfirming(false);
    if (await onRemove(chosen.map(row => row.id))) setChecked(new Set());
  }
  if (!visible || !rows.length) return null;
  return <>  <details className="session-history" open>
      <summary><History size={16} aria-hidden="true" />Sessões anteriores ({rows.length})</summary>
      <input type="search" className="session-search" aria-label="Buscar sessão" placeholder="Buscar por projeto, branch, versão ou ambiente" value={search} onChange={event => { setSearch(event.target.value); setShown(HISTORY_PAGE); }} />
      {found.length > 0 && <SelectionBar total={found.length} chosen={chosen.length} removing={removing} onRemove={() => setConfirming(true)}
        onToggleAll={() => setChecked(chosen.length === found.length ? new Set() : new Set(found.map(row => row.id)))} />}
      <SessionHead check /><section className="session-list" aria-label="Sessões anteriores">{found.slice(0, shown).map(row => <SessionRow key={row.id} row={row} checked={checked.has(row.id)} toggle={() => toggle(row.id)} selectedId={selectedId} setSelectedId={pick} />)}
        {!found.length && <p className="log-empty">Nenhuma sessão deste projeto.</p>}</section>
        {found.length > shown && <button type="button" className="link" onClick={() => setShown(count => count + HISTORY_PAGE)}>Mostrar mais {Math.min(HISTORY_PAGE, found.length - shown)} de {found.length - shown}</button>}
    </details>
    <ConfirmDialog open={confirming} title={removeTitle(sessions, installs)} confirmLabel="Excluir" onCancel={() => setConfirming(false)} onConfirm={() => { void remove(); }}>
      {sessions > 0 && <p>Os logs e a pasta {sessions > 1 ? 'dessas sessões' : 'desta sessão'} são apagados. Capturas salvas e o app instalado continuam.</p>}
      {installs > 0 && <p>O histórico {installs > 1 ? 'dessas instalações' : 'desta instalação'} é apagado. O app instalado no aparelho continua.</p>}
    </ConfirmDialog></>;
}
