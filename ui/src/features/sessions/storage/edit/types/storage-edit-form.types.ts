import type { Editing } from '../../table/types/storage.types';

export type Props = { editing: Editing; onChange: (next: Editing) => void; onSave: () => void; onCancel: () => void };
