import { type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';

export function BusyText({ busy, idle, working }: { busy: boolean; idle: string; working: string }): ReactNode {
  return busy ? <><LoaderCircle size={16} className="spin" aria-hidden="true" />{working}</> : idle;
}
