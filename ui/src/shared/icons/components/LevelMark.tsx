import { MousePointerClick } from 'lucide-react';
import { iconSize, levels } from '../constants/icons.constants';

export function LevelMark({ level, size = iconSize.sm }: { level: string; size?: number }) {
  const Icon = levels[level] ?? MousePointerClick;
  return <Icon size={size} aria-hidden="true" />;
}
