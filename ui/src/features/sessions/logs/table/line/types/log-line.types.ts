import type { Item, Line } from '../../../reading/types/log-model.types';

export type LogItemProps = { item: Item; needle: string; net: boolean; /** Filters keep every group open, so none can be closed. */ locked: boolean; picked: boolean; onOpen: (key: string, open: boolean) => void; onPick: (line: Line) => void };
