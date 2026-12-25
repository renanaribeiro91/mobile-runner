import type { Editing } from './storage.types';

export type Props = { editing: Editing; onChange: (next: Editing) => void; onSave: () => void; onCancel: () => void };
