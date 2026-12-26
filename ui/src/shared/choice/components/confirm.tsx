import { X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';

/** Native modal for a destructive action: Esc or Cancelar closes it; focus returns to whatever opened it. */
export function ConfirmDialog({ open, title, children, confirmLabel, confirmTone = 'danger', confirmDisabled = false, alternative, onConfirm, onCancel }: { open: boolean; confirmTone?: 'danger' | 'primary'; confirmDisabled?: boolean; alternative?: { label: string; onClick: () => void }; title: string; children: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) { dialog.showModal(); cancel.current?.focus(); }
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  // Shown only while asked: leaving the page open would lose the focus the native close hands back to whatever opened it.
  useLayoutEffect(() => () => { if (ref.current?.open) ref.current.close(); }, []);
  return <dialog ref={ref} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onCancel(); }}>
    <h3 id={titleId}>{title}</h3>
    {children}
    <div className="actions"><button type="button" ref={cancel} onClick={onCancel}><X size={16} aria-hidden="true" />Cancelar</button>
      {alternative && <button type="button" className={confirmTone} onClick={alternative.onClick}>{alternative.label}</button>}
      <button type="button" className={confirmTone} disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</button></div>
  </dialog>;
}
