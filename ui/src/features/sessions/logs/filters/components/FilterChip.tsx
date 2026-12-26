import { LevelMark } from '../../../../../shared/icons/components/LevelMark';
import { OriginIcon } from '../../../../../shared/icons/components/OriginIcon';

export const FilterChip = ({ kind, id, text, count, on, onToggle }: { kind: 'level' | 'origin'; id: string; text: string; count: number; on: boolean; onToggle: (id: string) => void }) =>
  <button type="button" className="chip" aria-pressed={on} onClick={() => onToggle(id)}>{kind === 'level' ? <LevelMark level={id} /> : <OriginIcon origin={id} />}{text}<span className="count">{count}</span></button>;
