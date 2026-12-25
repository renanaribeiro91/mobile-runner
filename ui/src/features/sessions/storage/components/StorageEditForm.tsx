import type { Editing } from '../model/storage.types';

type Props = { editing: Editing; onChange: (next: Editing) => void; onSave: () => void; onCancel: () => void };

export function StorageEditForm({ editing, onChange, onSave, onCancel }: Props) {
  return <form className="storage-edit" aria-label={editing.original ? `Editar ${editing.original}` : 'Adicionar valor'} onSubmit={event => { event.preventDefault(); onSave(); }}>
    <label>Chave<input type="text" required value={editing.key} onChange={event => onChange({ ...editing, key: event.target.value })} /></label>
    <label>Valor<textarea rows={4} value={editing.value} onChange={event => onChange({ ...editing, value: event.target.value })} /></label>
    <div className="storage-edit-actions"><button type="submit" className="primary" disabled={!editing.key}>Salvar</button><button type="button" onClick={onCancel}>Cancelar</button></div>
  </form>;
}
