import type { RowView } from '../../workspace/model/session-facts.types';

export type Props = { visible: boolean; rows: RowView[]; selectedId: string; pick: (id: string) => void; isInstall: (id: string) => boolean; removing: boolean; onRemove: (ids: string[]) => Promise<boolean> };
