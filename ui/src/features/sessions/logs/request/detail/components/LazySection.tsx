import { type ReactNode, useState } from 'react';

/** A section that builds its content only once it is open: a closed block costs nothing. */
export function LazySection({ title, open: initial = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>{title}</summary>{open && children}</details>;
}
