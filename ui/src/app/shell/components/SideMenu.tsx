import { useState } from 'react';
import { AppWindow, Monitor, Moon, Sun } from 'lucide-react';
import { version as appVersion } from '../../../../../package.json';
import { pages, type PageId } from '../../navigation/constants/pages.constants';
import { read as readTheme, save as saveTheme } from '../../theme/model/theme';
import type { Theme } from '../../theme/types/theme.types';

const themes = [['dark', 'Tema escuro', Moon], ['light', 'Tema claro', Sun], ['auto', 'Tema automático (segue o sistema)', Monitor]] as const;

/** The menu: the screens, the theme and the version. `pending` is how much is missing on this computer. */
export function SideMenu({ page, pending, version, onOpen, onCheckVersion }: { page: PageId; pending: number; version: { text: string; detail?: string }; onOpen: (page: PageId) => void; onCheckVersion: () => void }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  return <aside className="side"><div className="side-inner">
    <div className="brand"><span className="brand-icon" aria-hidden="true"><AppWindow size={20} /></span><div><b>Mobile Runner</b><small>Rodar e testar apps</small></div></div>
    <nav aria-label="Navegação principal">{pages.map(item => <button key={item.id} type="button"
      aria-current={page === item.id ? 'page' : undefined} onClick={() => onOpen(item.id)}>
      <item.icon aria-hidden="true" size={18} />{item.label}
      {item.id === 'doctor' && pending > 0 ? <span className="nav-badge">{pending}<span className="sr-only"> pendente(s)</span></span> : null}</button>)}</nav>
    <fieldset className="theme-switch" aria-label="Tema">
      {themes.map(([value, label, Icon]) =>
        <button key={value} type="button" className="ghost" aria-pressed={theme === value} aria-label={label} title={label} onClick={() => { saveTheme(value); setTheme(value); }}><Icon size={16} aria-hidden="true" /></button>)}
    </fieldset>
    <p className="local-note" title={version.detail}>Versão {appVersion} · {version.text}
      {version.text !== 'verificando…' && <button type="button" className="link" onClick={onCheckVersion}>Verificar</button>}</p>
  </div></aside>;
}
