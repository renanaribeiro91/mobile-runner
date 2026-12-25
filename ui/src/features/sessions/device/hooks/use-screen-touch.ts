import { useRef, type PointerEvent, type RefObject } from 'react';
import { explain } from '../../../../shared/runner/runner-error';
import type { useLiveScreen } from '../../../live-screen/hooks/use-live-screen';
import { pointOn, sendInput, type Input } from '../model/device-input';
import { useDeviceKeys } from './use-device-keys';
import { useDevicePress } from './use-device-press';
import { useElementPick } from './use-element-pick';

const PREPARING_MS = 600;
const PREPARING_TOUCH = 'Preparando o toque…';

type Screen = Pick<ReturnType<typeof useLiveScreen>, 'meta' | 'interactive'>;
type Options = Screen & { sessionId: string; canvas: RefObject<HTMLCanvasElement | null>; ios: boolean; picking: boolean; onPickEnd?: () => void; setNotice: (text: string | ((current: string) => string)) => void };

/** What the person does over the picture becomes touch, scroll and keys on the device; while picking, the pointer chooses an element of the page instead. */
export function useScreenTouch({ sessionId, canvas, meta, interactive, ios, picking, onPickEnd, setNotice }: Options) {
  const waiting = useRef(false);
  const send = (input: Input) => {
    // A touch that waits for the device's control to be ready says so, and is delivered when it is; the clicks repeated meanwhile are not, or they would all land at once.
    if (waiting.current && (input.action === 'tap' || input.action === 'swipe')) return;
    const preparing = window.setTimeout(() => { waiting.current = ios; setNotice(PREPARING_TOUCH); }, PREPARING_MS);
    const settled = () => { clearTimeout(preparing); waiting.current = false; };
    void sendInput(sessionId, input).then(() => { settled(); setNotice(current => current === PREPARING_TOUCH ? '' : current); }, error => { settled(); setNotice(explain(error)); });
  };
  const toDevice = (event: { clientX: number; clientY: number }) => pointOn(canvas.current, meta.current, event);
  const press = useDevicePress({ sessionId, interactive, ios, toDevice, send });
  const keys = useDeviceKeys({ interactive, ios, size: meta, toDevice, send, onTyping: () => setNotice('') });
  const pick = useElementPick({ sessionId, picking, onFail: error => setNotice(explain(error)), onEnd: onPickEnd });
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (press.follow(event) || !picking) return;
    const point = toDevice(event); if (point) pick.hover(point);
  }
  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (picking) { const point = toDevice(event); if (point) { event.preventDefault(); pick.select(point); } }
    else if (interactive) press.begin(event);
  }
  return { send, trailLine: press.trailLine, handlers: { onPointerMove: pointerMove, onPointerDown: pointerDown, onPointerUp: press.end, onPointerCancel: press.cancel, onLostPointerCapture: press.cancel, onWheel: keys.wheel, onKeyDown: keys.keyDown } };
}
