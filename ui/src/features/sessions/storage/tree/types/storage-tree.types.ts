import type { Kind, Databases, Table, Selection } from '../../table/types/storage.types';

export type Props = { platform?: string; databases: Partial<Record<Kind, Databases>>; open: Record<string, Table[]>; selection: Selection; onToggle: (kind: Kind, database: string) => void; onChoose: (next: Selection) => void };
