import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const defaultSize = { width: 1280, height: 800 };
export const minSize = { minWidth: 800, minHeight: 560 };

const finite = value => Number.isFinite(value);
const overlaps = (bounds, area) => bounds.x < area.x + area.width && bounds.x + bounds.width > area.x && bounds.y < area.y + area.height && bounds.y + bounds.height > area.y;

export function restoreWindowState(file, displays) {
  let saved;
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch { return { ...defaultSize, maximized: false, fullScreen: false }; }
  const width = finite(saved.width) ? Math.max(minSize.minWidth, Math.round(saved.width)) : defaultSize.width;
  const height = finite(saved.height) ? Math.max(minSize.minHeight, Math.round(saved.height)) : defaultSize.height;
  const placed = finite(saved.x) && finite(saved.y) && displays.some(area => overlaps({ x: saved.x, y: saved.y, width, height }, area));
  return { width, height, ...(placed ? { x: Math.round(saved.x), y: Math.round(saved.y) } : {}), maximized: saved.maximized === true, fullScreen: saved.fullScreen === true };
}

export function trackWindowState(window, file) {
  const save = () => {
    if (window.isDestroyed()) return;
    const bounds = window.getNormalBounds();
    try { writeFileSync(file, JSON.stringify({ ...bounds, maximized: window.isMaximized(), fullScreen: window.isFullScreen() })); } catch { return; }
  };
  window.on('close', save);
}

export const windowStateFile = userData => path.join(userData, 'window-state.json');
