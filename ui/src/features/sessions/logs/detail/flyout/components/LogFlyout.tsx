import { type ReactNode, useCallback, useRef, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import type { CopyAction } from '../../../values/copy/types/copy-actions.types';
import type { Facet } from '../../../reading/types/log-model.types';
import { WIDTH_KEY, MIN_WIDTH } from '../constants/log-flyout.constants.ts';
import { widthKept } from '../model/flyout-width';
import { FacetContext } from '../../../values/field/model/facet-context';
import { FlyoutFooter } from './FlyoutFooter';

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
      <FacetContext value={onFacet}>{children}</FacetContext>
      <FlyoutFooter actions={actions} menu={menu} onFail={onFail} />
    </div>
  </aside>;
}
