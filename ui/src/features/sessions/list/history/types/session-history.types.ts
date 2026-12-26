import type { RowView } from '../../../workspace/facts/types/session-facts.types';

export type Props = { visible: boolean; rows: RowView[]; selectedId: string; pick: (id: string) => void; isInstall: (id: string) => boolean; removing: boolean; onRemove: (ids: string[]) => Promise<boolean> };
