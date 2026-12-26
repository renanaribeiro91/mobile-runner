// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { centerOf, glidePoints } from '../../../domain/screen/facts/screen-geometry.mjs';

/** The mouse on the iPhone Mirroring window: each gesture reads where the window is now and drives `mr-mirror`. @param {ReturnType<typeof import('./mirroring-window.mjs').createMirroringWindow>} screen */
export function createMirroringGestures({ window, toScreen, tell: helperRun }) {
  /** The window as it is now, with the map from image pixels to the Mac's screen. */
  async function aim() {
    const view = await window();
    return { view, map: await toScreen(view) };
  }

  async function pointOf(/** @type {any} */ entry, /** @type {any} */ args, /** @type {any} */ map) {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    return { x: Math.round(map.size.width / 2), y: Math.round(map.size.height / 2) };
  }

  const dragBetween = (/** @type {{ x: number, y: number }} */ from, /** @type {{ x: number, y: number }} */ to, /** @type {number} */ ms) =>
    helperRun(['drag', String(from.x), String(from.y), String(to.x), String(to.y), String(ms)]);

  async function glide(/** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger, /** @type {number} */ ms) {
    const { map } = await aim();
    const path_ = glidePoints({ size: entry ? { w: entry.rect.w, h: entry.rect.h } : { w: map.size.width, h: map.size.height }, middle: await pointOf(entry, args, map), finger, amount: args.amount, screen: { w: map.size.width, h: map.size.height } });
    await dragBetween(map.point({ x: path_.x, y: path_.y }), map.point({ x: path_.x2, y: path_.y2 }), ms);
  }

  async function click(/** @type {any} */ entry, /** @type {any} */ args, hold = 0) {
    const { map } = await aim();
    const at = map.point(await pointOf(entry, args, map));
    await helperRun(['click', String(at.x), String(at.y), String(hold)]);
  }

  async function scroll(/** @type {any} */ entry, /** @type {any} */ args) {
    const { view, map } = await aim();
    const at = map.point(await pointOf(entry, args, map));
    const span = (entry ? entry.rect.h / map.fy : view.h) * (args.amount ?? 0.5);
    const spanX = (entry ? entry.rect.w / map.fx : view.w) * (args.amount ?? 0.5);
    const [dy, dx] = { down: [-span, 0], up: [span, 0], right: [0, -spanX], left: [0, spanX] }[/** @type {'down' | 'up' | 'left' | 'right'} */ (args.direction)] ?? [0, 0];
    await helperRun(['scroll', String(at.x), String(at.y), String(Math.round(dy)), String(Math.round(dx))]);
  }

  async function swipe(/** @type {any} */ entry, /** @type {any} */ args) {
    if (!args.to || typeof args.to !== 'object') return glide(entry, args, args.direction, 250);
    const { map } = await aim();
    return dragBetween(map.point(await pointOf(entry, args, map)), map.point(args.to), 250);
  }

  async function drag(/** @type {any} */ entry, /** @type {any} */ args) {
    const to = args.toEntry ? centerOf(args.toEntry) : args.to && typeof args.to === 'object' ? args.to : null;
    if (!to) throw new RunnerError('ARGUMENT_INVALID');
    const { map } = await aim();
    await dragBetween(map.point(await pointOf(entry, args, map)), map.point(to), args.durationMs ?? 800);
  }

  return { click, scroll, swipe, drag };
}
