import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { useBrief } from '../../../../../../shared/timing/hooks/use-brief';
import { textOf } from '../../../values/copy/model/copy-text';
import type { CopyAction } from '../../../values/copy/types/copy-actions.types';

/** What copies the whole event (or the request as a command): text buttons at the end of the detail, "Copiado" on the one just used; `menu` is the "Copiar" list that opens in place, with the arrows, Home, End and Esc. */
export function FlyoutFooter({ actions, menu = [], onFail }: { actions: CopyAction[]; menu?: CopyAction[]; onFail: () => void }) {
  const [done, setDone] = useBrief('', 2000);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) list.current?.querySelector('button')?.focus(); }, [open]);
  const copy = ({ id, ...action }: CopyAction) => { const text = textOf({ id, ...action }); if (text !== null) void navigator.clipboard.writeText(text).then(() => setDone(id), onFail); };
  function navigate(event: React.KeyboardEvent) {
    const items = [...(list.current?.querySelectorAll('button') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = event.key === 'ArrowDown' ? (at + 1) % items.length : event.key === 'ArrowUp' ? (at - 1 + items.length) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1;
    if (to >= 0) { event.preventDefault(); event.stopPropagation(); items[to].focus(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }
  const menuDone = menu.some(item => item.id === done);
  return <div className="log-flyout-foot">
    {actions.map(action => <button key={action.id} type="button" className="ghost" disabled={action.text === null} onClick={() => copy(action)}>
      {done === action.id ? <Check size={14} aria-hidden={true} /> : <action.Icon size={14} aria-hidden={true} />}{done === action.id ? 'Copiado' : action.label}</button>)}
    {menu.length > 0 && <button ref={trigger} type="button" className="ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(current => !current)}>
      {menuDone ? <Check size={14} aria-hidden={true} /> : <Copy size={14} aria-hidden={true} />}{menuDone ? 'Copiado' : 'Copiar'}<ChevronDown size={14} aria-hidden={true} /></button>}
    {open && <div ref={list} role="menu" aria-label="Copiar" className="log-copy-menu" onKeyDown={navigate}>
      {menu.map(item => <button key={item.id} type="button" role="menuitem" className="ghost" disabled={item.text === null} onClick={() => { copy(item); setOpen(false); trigger.current?.focus(); }}><item.Icon size={14} aria-hidden={true} />{item.label}</button>)}
    </div>}
    <span className="sr-only" role="status">{done ? 'Copiado' : ''}</span>
  </div>;
}
