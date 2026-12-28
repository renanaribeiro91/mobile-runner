import { useRef, type PointerEvent, type WheelEvent } from 'react';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { pointOn, sendInput } from '../model/device-input';
import type { Input } from '../types/device-input.types';
import { useDeviceKeys } from './use-device-keys';
import { useDevicePress } from './use-device-press';
import { useElementPick } from '../../pick/hooks/use-element-pick';
import { PREPARING_MS, PREPARING_TOUCH } from '../constants/use-screen-touch.constants.ts';
import type { Options } from '../types/use-screen-touch.types';

/** What the person does over the picture becomes touch, scroll and keys on the device; while picking, the pointer chooses an element of the page instead. */
export function useScreenTouch({ sessionId, canvas, meta, interactive, ios, picking, onPickEnd, setNotice }: Options) {
  const waiting = useRef(false);
  const send = (input: Input) => {
    // A touch that waits for the device's control to be ready says so, and is delivered when it is; the clicks repeated meanwhile are not, or they would all land at once.
    if (waiting.current && (input.action === 'tap' || input.action === 'swipe')) return Promise.resolve();
    const preparing = window.setTimeout(() => { waiting.current = ios; setNotice(PREPARING_TOUCH); }, PREPARING_MS);
    const settled = () => { clearTimeout(preparing); waiting.current = false; };
    return sendInput(sessionId, input).then(() => { settled(); setNotice(current => current === PREPARING_TOUCH ? '' : current); }, error => { settled(); setNotice(explain(error)); });
  };
  const toDevice = (event: { clientX: number; clientY: number }) => pointOn(canvas.current, meta.current, event);
  const press = useDevicePress({ sessionId, interactive, toDevice, send });
  const keys = useDeviceKeys({ interactive, ios, size: meta, live: press.live, toDevice, send, onTyping: () => setNotice('') });
  const pick = useElementPick({ sessionId, picking, size: meta, onFail: error => setNotice(explain(error)), onEnd: onPickEnd });
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (press.follow(event) || !picking) return;
    const point = toDevice(event); if (point) pick.hover(point); else pick.leave();
  }
  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (picking) { const point = toDevice(event); if (point) { event.preventDefault(); pick.select(point); } }
    else if (interactive) { keys.settle(); press.begin(event); }
  }
  return { send, trailLine: press.trailLine, outline: pick.outline, handlers: { onPointerLeave: pick.leave, onPointerMove: pointerMove, onPointerDown: pointerDown, onPointerUp: press.end, onPointerCancel: press.cancel, onLostPointerCapture: press.cancel, onWheel: (event: WheelEvent<HTMLCanvasElement>) => { pick.leave(); keys.wheel(event); }, onKeyDown: keys.keyDown } };
}
