import { invoke } from '../../../../shared/runner/runner';

export type Input = { action: 'tap'; x: number; y: number } | { action: 'swipe'; x: number; y: number; x2: number; y2: number; durationMs: number; path?: Timed[] }
  | { action: 'text'; text: string } | { action: 'key'; key: 'back' | 'home' | 'apps' | 'enter' | 'delete' } | { action: 'power-off' };

export type Point = { x: number; y: number };
export type Timed = Point & { t: number };
const actOf = (input: Exclude<Input, { action: 'power-off' }>) => input.action === 'tap' ? { action: 'tap', at: { x: input.x, y: input.y } }
  : input.action === 'swipe' ? { action: 'swipe', at: { x: input.x, y: input.y }, to: { x: input.x2, y: input.y2 }, durationMs: input.durationMs, ...(input.path ? { path: input.path } : {}) }
    : input.action === 'text' ? { action: 'type', text: input.text } : { action: 'press', key: input.key };
export const sendInput = (sessionId: string, input: Input) => input.action === 'power-off' ? invoke('device.powerOff', { sessionId }) : invoke('device.act', { sessionId, check: false, ...actOf(input) });

type Size = { width: number; height: number };
/** The point of the device under the pointer: the picture is centered and keeps its shape inside the canvas. Null outside it. */
export function pointOn(canvas: HTMLCanvasElement | null, size: Size | null, event: { clientX: number; clientY: number }): Point | null {
  const box = canvas?.getBoundingClientRect();
  if (!canvas || !box?.width || !box.height || !size) return null;
  const sourceWidth = canvas.width || size.width;
  const sourceHeight = canvas.height || size.height;
  const scale = Math.min(box.width / sourceWidth, box.height / sourceHeight);
  const width = sourceWidth * scale; const height = sourceHeight * scale;
  const x = event.clientX - box.left - (box.width - width) / 2;
  const y = event.clientY - box.top - (box.height - height) / 2;
  if (x < 0 || y < 0 || x > width || y > height) return null;
  const clamp = (value: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(value)));
  return { x: clamp(x / width * size.width, size.width), y: clamp(y / height * size.height, size.height) };
}
