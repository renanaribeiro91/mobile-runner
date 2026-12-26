import { useEffect, useRef, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** A <details> that opens by itself when something needs attention, without remounting or fighting the user's toggle. */
export function Disclosure({ icon: Icon, summary, summaryId, openWhen = false, onOpen, onClose, children }: { icon?: LucideIcon; summary: ReactNode; summaryId?: string; openWhen?: boolean; onOpen?: () => void; onClose?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (openWhen && ref.current) ref.current.open = true; }, [openWhen]);
  return <details ref={ref} onToggle={event => { if (event.currentTarget.open) onOpen?.(); else onClose?.(); }}><summary id={summaryId}>{Icon && <Icon size={16} aria-hidden="true" />}{summary}</summary>{children}</details>;
}
