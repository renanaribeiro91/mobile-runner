import { ChevronRight, Cookie, Database, HardDrive, Table2, Timer } from 'lucide-react';
import { inspectorLimits } from '../../../../../../src/contexts/observation/domain/inspector/inspector-text.mjs';
import { iconSize } from '../../../../shared/components/icons';
import type { Databases, Kind, Selection, Table } from '../model/storage.types';
import { keyOf } from '../hooks/use-storage-tree';

const flat: [Kind, string, typeof HardDrive][] = [['local', 'localStorage', HardDrive], ['session', 'sessionStorage', Timer], ['cookies', 'Cookies', Cookie]];
const groups: [Kind, string, typeof HardDrive][] = [['indexeddb', 'IndexedDB', Database], ['sqlite', 'SQLite', Database]];

type Props = { platform?: string; databases: Partial<Record<Kind, Databases>>; open: Record<string, Table[]>; selection: Selection; onToggle: (kind: Kind, database: string) => void; onChoose: (next: Selection) => void };

export function StorageTree({ platform, databases, open, selection, onToggle, onChoose }: Props) {
  const limits = inspectorLimits(platform);
  return <div className="storage-tree">
    <ul aria-label="O que o app guarda">
      {flat.map(([kind, label, Icon]) => <li key={kind}><button type="button" aria-pressed={selection.kind === kind} onClick={() => onChoose({ kind })}><Icon size={iconSize.sm} aria-hidden="true" />{label}</button></li>)}
      {/* SQLite is listed when there is a database or a reason it cannot be read; a browser or an app without one says nothing instead of "none". */}
      {groups.filter(([kind]) => kind !== 'sqlite' || databases.sqlite?.names.length || databases.sqlite?.problem || limits.sqlite).map(([kind, label, Icon]) => <li key={kind} className="storage-group">
        <span><Icon size={iconSize.sm} aria-hidden="true" />{label}</span>
        {kind === 'sqlite' && limits.sqlite && <p className="hint">{limits.sqlite}</p>}
        {!(kind === 'sqlite' && limits.sqlite) && databases[kind]?.problem && <p className="hint">{databases[kind]?.problem}</p>}
        {!(kind === 'sqlite' && limits.sqlite) && databases[kind] && !databases[kind]?.problem && !databases[kind]?.names.length && <p className="hint">Nenhum banco encontrado neste app.</p>}
        <ul>{databases[kind]?.names.map(name => {
          const tables = open[keyOf(kind, name)];
          return <li key={name}>
            <button type="button" aria-expanded={Boolean(tables)} onClick={() => onToggle(kind, name)}><ChevronRight size={iconSize.sm} aria-hidden="true" />{name}</button>
            {tables && <ul>{tables.map(table => <li key={table.name}><button type="button" aria-pressed={selection.database === name && selection.table === table.name && selection.kind === kind} onClick={() => onChoose({ kind, database: name, table: table.name })}><Table2 size={iconSize.sm} aria-hidden="true" />{table.name}{table.rows !== undefined && <span className="count">{table.rows}</span>}</button></li>)}</ul>}
          </li>;
        })}</ul>
      </li>)}
    </ul>
  </div>;
}
