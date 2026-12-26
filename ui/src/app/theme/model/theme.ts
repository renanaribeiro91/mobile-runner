import { KEY } from '../constants/theme.constants.ts';
import type { Theme } from '../types/theme.types';

export const read = (): Theme => {
  try { const value = localStorage.getItem(KEY); return value === 'light' || value === 'auto' ? value : 'dark'; } catch { return 'dark'; }
};
export function apply(theme: Theme) { document.documentElement.dataset.theme = theme; }
export function save(theme: Theme) { apply(theme); try { localStorage.setItem(KEY, theme); } catch { /* storage unavailable: applies for this session only */ } }
// Runs on import, before React renders, so there is no flash of the wrong theme.
apply(read());
