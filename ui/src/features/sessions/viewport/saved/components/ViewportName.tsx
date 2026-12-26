import { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { MAX_NAME } from '../constants/viewport-name.constants.ts';

/** Keeps the current size as one of the person's own devices, with a name. */
export function ViewportName({ onSave }: { onSave: (name: string) => void }) {
  const [naming, setNaming] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => { if (naming) name.current?.focus(); }, [naming]);
  if (!naming) return <button type="button" className="ghost" onClick={() => setNaming(true)}><Plus size={iconSize.md} aria-hidden="true" />Salvar aparelho</button>;
  return <form className="viewport-name" onSubmit={event => { event.preventDefault(); const title = name.current?.value.trim(); if (title) { setNaming(false); onSave(title.slice(0, MAX_NAME)); } }}>
    <input ref={name} type="text" aria-label="Nome do aparelho" placeholder="Nome do aparelho" maxLength={MAX_NAME} onKeyDown={event => { if (event.key === 'Escape') setNaming(false); }} />
    <button type="submit" aria-label="Guardar"><Check size={iconSize.md} aria-hidden="true" /></button>
  </form>;
}
