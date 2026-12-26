import { MIN, MAX } from '../constants/viewport-size.constants.ts';
import { catalog } from '../../saved/model/viewport-memory';
import { FREE } from '../../saved/constants/viewport-memory.constants.ts';
import type { ViewportChoice } from '../../saved/types/viewport-memory.types';
import type { Device } from '../types/use-viewport.types';

export const clamp = (value: number) => Math.min(MAX, Math.max(MIN, Math.round(value) || MIN));

/** The size the page is shown at, from the person's choice: the device (or free numbers), turned or not. */
export function sizeOf(choice: ViewportChoice, device: Device | undefined) {
  const base = device ?? choice;
  const [width, height] = choice.rotated ? [base.height, base.width] : [base.width, base.height];
  return { width, height };
}

export const deviceOf = (choice: ViewportChoice, id = choice.device): Device | undefined => catalog.find(item => item.id === id) ?? choice.custom.find(item => item.id === id);

export function windowRequest(next: ViewportChoice) {
  if (next.device === FREE) return { reset: true, window: 'maximize' };
  const device = deviceOf(next);
  const known = catalog.some(item => item.id === next.device) ? { preset: next.device } : { deviceScaleFactor: device?.dpr ?? 1, mobile: Boolean(device), touch: Boolean(device) };
  return { window: 'restore', params: { ...known, ...sizeOf(next, device), ...(next.zoom === 'fit' ? { fit: true } : { scale: Number(next.zoom) }) } };
}
