import { AlertTriangle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import type { UpdateStatus } from '../types/update.types';

/** The mark of each step of the update. */
export function UpdateIcon({ phase }: { phase: Exclude<UpdateStatus['phase'], 'idle'> }) {
  if (phase === 'available') return <Download size={18} aria-hidden />;
  if (phase === 'preparing' || phase === 'applying') return <Loader2 size={18} className="update-spin" aria-hidden />;
  if (phase === 'error') return <AlertTriangle size={18} aria-hidden />;
  return <CheckCircle2 size={18} aria-hidden />;
}
