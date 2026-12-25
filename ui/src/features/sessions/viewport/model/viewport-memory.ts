import presets from '../../../../../../src/contracts/device-presets.json';

export type Preset = { id: string; name: string; group: string; width: number; height: number; dpr: number; mobile: boolean; touch: boolean; userAgent: string };
export type CustomDevice = { id: string; name: string; width: number; height: number; dpr: number };
export type Zoom = 'fit' | '1' | '0.75' | '0.5';
export type ViewportChoice = { device: string; width: number; height: number; rotated: boolean; zoom: Zoom; custom: CustomDevice[] };

export const catalog: Preset[] = presets.devices;
export const FREE = 'free';
export const RESPONSIVE = 'responsive';
export const zooms: [Zoom, string][] = [['fit', 'Ajustar'], ['1', '100%'], ['0.75', '75%'], ['0.5', '50%']];
export const initial: ViewportChoice = { device: FREE, width: 390, height: 844, rotated: false, zoom: 'fit', custom: [] };

const key = 'runner.viewport';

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
