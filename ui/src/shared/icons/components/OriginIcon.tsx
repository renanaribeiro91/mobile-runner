import { Terminal } from 'lucide-react';
import { iconSize, origins } from '../constants/icons.constants';

export function OriginIcon({ origin, size = iconSize.sm }: { origin: string; size?: number }) {
  const Icon = origins[origin] ?? Terminal;
  return <Icon size={size} aria-hidden="true" />;
}
