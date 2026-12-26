import { AppWindow, Bot, Bug, CircleX, Hammer, Info, Network, Smartphone, Terminal, TriangleAlert, BarChart3 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** The one icon scale of the product: control icons are `md`, dense ones (chips, log rows, facts) `sm`, headings `lg`. Stroke comes from `svg.lucide` in styles.css. */
export const iconSize = { sm: 14, md: 16, lg: 20 } as const;

/** One mark per platform, shared by the session list, the device and the platform choice of a new session. */
export const platformIcons: Record<string, LucideIcon> = { web: AppWindow, android: Bot, ios: Smartphone };

/** What each log origin is, so a row or a chip is recognized before it is read. */
export const origins: Record<string, LucideIcon> = { runner: Terminal, build: Hammer, console: Smartphone, http: Network, analytics: BarChart3, android: Smartphone, ios: Smartphone, activity: Bot };

export const levels: Record<string, LucideIcon> = { error: CircleX, warn: TriangleAlert, info: Info, debug: Bug };
