import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Copy, EyeOff, ListFilter, X } from 'lucide-react';
import { CopyActions, textOf } from './CopyActions';
import type { CopyAction } from '../model/copy-actions.types';
import type { Facet, FacetKey } from '../model/log-model.types';
import { WIDTH_KEY, MIN_WIDTH, DEFAULT_WIDTH } from '../model/log-flyout.constants.ts';

const widthKept = () => { try { return Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH; } catch { return DEFAULT_WIDTH; } };

const FacetContext = createContext<((facet: Facet) => void) | null>(null);

/** "Mostrar só isso" and "Esconder isso" for one field: each becomes a removable chip above the list. */
function FacetButtons({ label, facet }: { label: string; facet: { key: FacetKey; value: string } }) {
  const apply = useContext(FacetContext);
  if (!apply || !facet.value) return null;
  return <fieldset className="log-actions"><legend className="sr-only">Filtrar por {label}</legend>
    <button type="button" className="ghost" aria-label={`Mostrar só ${label}: ${facet.value}`} title="Mostrar só isso" onClick={() => apply({ ...facet, mode: 'only' })}><ListFilter size={14} aria-hidden={true} /></button>
    <button type="button" className="ghost" aria-label={`Esconder ${label}: ${facet.value}`} title="Esconder isso" onClick={() => apply({ ...facet, mode: 'hide' })}><EyeOff size={14} aria-hidden={true} /></button>
  </fieldset>;
}

/** One field of an event: its name in grey, its value as it came (long text wraps), a copy button for the pure value and, where it makes sense, the two filters. They show on hover and with the keyboard. */
export function Field({ label, value, onFail, facet, children }: { label: string; value: string; onFail: () => void; facet?: { key: FacetKey; value: string }; children?: ReactNode }) {
  return <div className="log-field">
    <dt>{label}</dt>
    <dd><span className="log-field-value">{children ?? value}</span>
      <span className="log-field-tools">
        <CopyActions label={`Copiar ${label}`} onFail={onFail} actions={[{ id: label, label: `Copiar ${label}`, Icon: Copy, text: value }]} />
        {facet && <FacetButtons label={label} facet={facet} />}
      </span></dd>
  </div>;
}

/** What copies the whole event (or the request as a command): text buttons at the end of the detail, "Copiado" on the one just used; `menu` is the "Copiar" list that opens in place, with the arrows, Home, End and Esc. */
function Footer({ actions, menu = [], onFail }: { actions: CopyAction[]; menu?: CopyAction[]; onFail: () => void }) {
  const [done, setDone] = useState('');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!done) return; const timer = setTimeout(() => setDone(''), 2000); return () => clearTimeout(timer); }, [done]);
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

/**
 * The event's detail, beside the list and never over it: the list, the device and its clicks keep working. The width follows the edge (kept between openings); in a narrow area the panel takes the width and "Voltar à lista" brings the list back.
 */
export function LogFlyout({ title, onClose, actions, menu, onFacet, onFail, children }: { title: string; onClose: () => void; actions: CopyAction[]; menu?: CopyAction[]; onFacet: (facet: Facet) => void; onFail: () => void; children: ReactNode }) {
  const [width, setWidth] = useState(widthKept);
  const panel = useRef<HTMLElement>(null);
  const clamp = useCallback((value: number) => {
    const room = panel.current?.parentElement?.clientWidth ?? 1200;
    return Math.round(Math.min(Math.max(value, MIN_WIDTH), Math.max(MIN_WIDTH, Math.min(room * 0.7, room - 368))));
  }, []);
  const keep = (value: number) => { setWidth(value); try { localStorage.setItem(WIDTH_KEY, String(value)); } catch { /* the width is only a convenience */ } };
  function drag(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const edge = event.currentTarget; edge.setPointerCapture(event.pointerId);
    const right = panel.current?.getBoundingClientRect().right ?? 0;
    const move = (at: PointerEvent) => setWidth(clamp(right - at.clientX));
    const stop = (at: PointerEvent) => { edge.removeEventListener('pointermove', move); edge.removeEventListener('pointerup', stop); keep(clamp(right - at.clientX)); };
    edge.addEventListener('pointermove', move); edge.addEventListener('pointerup', stop);
  }
  return <aside ref={panel} className="log-flyout" aria-label="Detalhe do evento" style={{ '--flyout-w': `${width}px` } as React.CSSProperties}>
    {/* biome-ignore lint/a11y/useSemanticElements: a separator that can be focused and moved is the window's pattern for a splitter. */}
    <div className="log-resize" role="separator" aria-orientation="vertical" aria-label="Largura do detalhe" aria-valuenow={width} tabIndex={0} onPointerDown={drag}
      onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); keep(clamp(width + (event.key === 'ArrowLeft' ? 24 : -24))); } }} />
    <header className="log-flyout-head">
      <button type="button" className="ghost log-flyout-back" onClick={onClose}><ArrowLeft size={14} aria-hidden="true" />Voltar à lista</button>
      <h3>{title}</h3>
      <button type="button" className="ghost log-flyout-close" aria-label="Fechar detalhe" title="Fechar (Esc)" onClick={onClose}><X size={14} aria-hidden="true" /></button>
    </header>
    <div className="log-flyout-body">
      <FacetContext.Provider value={onFacet}>{children}</FacetContext.Provider>
      <Footer actions={actions} menu={menu} onFail={onFail} />
    </div>
  </aside>;
}
