import type { Rect, Point } from '../types/agent-mark.types';

export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const rectOf = (value: unknown): Rect | undefined => {
  const rect = value as Rect | undefined;
  return rect && [rect.x, rect.y, rect.w, rect.h].every(isNumber) && rect.w > 0 && rect.h > 0 ? rect : undefined;
};
export const pointOf = (value: unknown): Point | undefined => {
  const point = value as Point | undefined;
  return point && isNumber(point.x) && isNumber(point.y) ? point : undefined;
};
