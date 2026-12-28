// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { flatten } from '../../../domain/screen/tree/nodes/nodes.mjs';
import { centreOf, distance, within } from '../../../domain/screen/facts/screen-geometry.mjs';
import { INERT_ROLES, KEYBOARD_SETTLE_MS } from '../../session/control/device-control.constants.mjs';

const keyboardOf = (/** @type {any[]} */ nodes) => flatten(nodes).find(node => node.role === 'keyboard' && node.rect);

/** @param {{ reader: ReturnType<typeof import('../screen/screen-reader.mjs').createScreenReader>, native?: any, sleep: (ms: number) => Promise<void> }} deps */
export function createReachableTarget({ reader, native, sleep }) {
  /**
   * The element a touch is about to press, made safe to press: when the keyboard covers its centre (or the centre is off the screen) the keyboard is dismissed (the platform's own way, else a tap on
   * an inert spot of the page), the element is found again where it is now and its fresh place is used. If it is still not reachable the touch is refused, never sent to another element.
   */
  async function reachable(/** @type {any} */ adapter, /** @type {any} */ entry, /** @type {any} */ first) {
    let seen = first;
    const covered = (/** @type {any} */ view, /** @type {any} */ rect) => {
      const point = centreOf(rect), keyboard = keyboardOf(view?.nodes ?? []), screen = view?.screen ?? reader.screen;
      return Boolean(keyboard && within(point, keyboard.rect)) || Boolean(screen && (point.x < 0 || point.y < 0 || point.x > screen.w || point.y > screen.h));
    };
    const same = (/** @type {any} */ node) => entry.key !== undefined ? node.key === entry.key : node.role === entry.role && node.name === entry.name;
    // The page moves when the keyboard opens or closes: the element is looked up where it is now, nearest to where it was.
    const placed = (/** @type {any} */ view) => {
      const was = centreOf(entry.rect), found = flatten(view?.nodes ?? []).filter(same).filter(node => node.rect);
      return found.sort((a, b) => distance(a.rect, was) - distance(b.rect, was))[0];
    };
    // A page brings its own element into view: what is out of it now is scrolled to, and its place read again.
    const outside = (/** @type {any} */ node) => !node || within(centreOf(node.rect), { x: 0, y: 0, ...(seen?.screen ?? reader.screen) }) === false;
    if (adapter.reveal && outside(placed(seen))) { await adapter.reveal(entry); seen = await reader.glance(); }
    if ((placed(seen) ?? entry).state?.disabled) {
      await sleep(KEYBOARD_SETTLE_MS);
      seen = await reader.glance();
      if ((placed(seen) ?? entry).state?.disabled) throw new RunnerError('ELEMENT_NOT_ACTIONABLE', { reason: 'o elemento está desativado' });
    }
    const here = placed(seen);
    const current = here ? { ...entry, rect: here.rect } : entry;
    if (!covered(seen, current.rect)) return current;
    await native?.dismissKeyboard?.().catch(() => {});
    await sleep(KEYBOARD_SETTLE_MS);
    let view = await reader.glance().catch(() => undefined);
    const keyboard = keyboardOf(view?.nodes ?? []);
    if (keyboard) {
      const inert = flatten(view.nodes).find(node => INERT_ROLES.has(node.role) && node.rect?.w > 0 && node.rect?.h > 0 && !node.actions?.length && !within(centreOf(node.rect), keyboard.rect));
      if (inert) { await adapter.tap({ ...inert }, {}); await sleep(KEYBOARD_SETTLE_MS); view = await reader.glance().catch(() => undefined); }
    }
    const free = placed(view);
    if (!free || covered(view, free.rect)) throw new RunnerError('TARGET_COVERED');
    return { ...entry, rect: free.rect };
  }

  return reachable;
}
