import presets from '../../../../../../../src/contracts/devices/device-presets.json';
import { FREE, key } from '../constants/viewport-memory.constants.ts';
import type { Preset, Zoom, ViewportChoice } from '../types/viewport-memory.types';

export const catalog: Preset[] = presets.devices;
export const zooms: [Zoom, string][] = [['fit', 'Ajustar'], ['1', '100%'], ['0.75', '75%'], ['0.5', '50%']];
export const initial: ViewportChoice = { device: FREE, width: 390, height: 844, rotated: false, zoom: 'fit', custom: [] };

/** What the person last chose for the browser size of a project (AD-20: screen state belongs to the project and is read when the screen mounts). */
export function recallViewport(project: string): ViewportChoice {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}')?.[project];
    return stored && typeof stored === 'object' ? { ...initial, ...stored } : initial;
  } catch { return initial; }
}

export function rememberViewport(project: string, choice: ViewportChoice) {
  try { localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), [project]: choice })); }
  catch { /* the choice just is not remembered */ }
}
