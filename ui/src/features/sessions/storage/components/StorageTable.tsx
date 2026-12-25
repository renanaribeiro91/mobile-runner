import { Pencil, Trash2 } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { DataTree, holdsData } from '../../logs/components/ValueTree';
import { PAGE } from '../model/storage-page';
import type { Page } from '../model/storage.types';

const cell = (value: unknown) => value === null ? 'NULL' : typeof value === 'object' ? JSON.stringify(value) : String(value);

type Props = { page: Page; offset: number; editable: boolean; onOffset: (offset: number) => void; onEdit: (key: string) => void; onRemove: (key: string) => void };

export function StorageTable({ page, offset, editable, onOffset, onEdit, onRemove }: Props) {
  return <>
    <div className="storage-scroll">
      <table><thead><tr>{page.columns.map(name => <th key={name} scope="col">{name}</th>)}{editable && <th scope="col"><span className="sr-only">Ações</span></th>}</tr></thead>
        <tbody>{page.rows.map((row, index) => <tr key={`${offset}-${index}`}>{page.columns.map(name => holdsData(row[name]) ? <td key={name} className="storage-data"><DataTree value={row[name]} /></td> : <td key={name} title={cell(row[name])}>{cell(row[name])}</td>)}
          {editable && <td className="storage-row-actions"><button type="button" className="ghost" aria-label={`Editar ${cell(row.Chave)}`} title="Editar" onClick={() => onEdit(String(row.Chave))}><Pencil size={iconSize.sm} aria-hidden="true" /></button>
            <button type="button" className="ghost" aria-label={`Apagar ${cell(row.Chave)}`} title="Apagar" onClick={() => onRemove(String(row.Chave))}><Trash2 size={iconSize.sm} aria-hidden="true" /></button></td>}</tr>)}</tbody></table>
      {!page.rows.length && <p className="hint">Sem linhas.</p>}
    </div>
    {(offset > 0 || page.more) && <div className="storage-pager"><span>{`Linhas ${page.offset + 1} a ${page.offset + page.rows.length}`}</span>
      <button type="button" disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - PAGE))}>Anteriores</button>
      <button type="button" disabled={!page.more} onClick={() => onOffset(offset + PAGE)}>Próximas</button></div>}
  </>;
}
