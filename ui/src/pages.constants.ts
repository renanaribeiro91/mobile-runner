import { BookOpen, Bot, FolderGit2, Play, Settings, Smartphone, TerminalSquare } from 'lucide-react';

/** The screens of the app, in the order of the menu. */
export const pages = [
  { id: 'new', icon: Play, label: 'Nova sessão' },
  { id: 'sessions', icon: TerminalSquare, label: 'Sessões' },
  { id: 'mirror', icon: Smartphone, label: 'Espelhamento' },
  { id: 'repos', icon: FolderGit2, label: 'Projetos' },
  { id: 'agents', icon: Bot, label: 'Agentes' },
  { id: 'doctor', icon: Settings, label: 'Ajustes' },
  { id: 'help', icon: BookOpen, label: 'Ajuda' },
] as const;
export type PageId = typeof pages[number]['id'];
export const isPage = (id: string): id is PageId => pages.some(page => page.id === id);
