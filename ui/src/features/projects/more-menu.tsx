import { useEffect, useRef, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';

/** The "⋯" of a screen: the rare actions, kept away from the main one. Items are `role="menuitem"` buttons that call `close` first. */
export function MoreMenu({ children, label = 'Mais ações' }: { children: (close: () => void) => ReactNode; label?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const away = (event: Event) => { if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false; };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);
  const close = () => { if (menu.current) menu.current.open = false; };
  return <details ref={menu} className="more-menu">
    <summary aria-label={label}><Ellipsis size={16} aria-hidden="true" /></summary>
    <div role="menu" className="more-menu-list">{children(close)}</div>
  </details>;
}
