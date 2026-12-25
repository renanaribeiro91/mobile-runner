import type { Page } from './storage.types';

export type Props = { page: Page; offset: number; editable: boolean; onOffset: (offset: number) => void; onEdit: (key: string) => void; onRemove: (key: string) => void };
