import { useRef, type KeyboardEvent, type RefObject, type WheelEvent } from 'react';
import type { Input, Point } from '../model/device-input';

/** Letters typed closer than this go together: one call per word instead of one per key keeps typing responsive. */
const TYPING_MS = 150;
/** A wheel turns into swipes, one at most in this long, over this share of the screen. */
const WHEEL_MS = 250;
const WHEEL_SHARE = 0.3;

type Options = { interactive: boolean; ios: boolean; size: RefObject<{ height: number } | null>; toDevice: (event: { clientX: number; clientY: number }) => Point | null; send: (input: Input) => void; onTyping: () => void };

/** The computer's keyboard and wheel, on the device. */
export function useDeviceKeys({ interactive, ios, size: meta, toDevice, send, onTyping }: Options) {
  const typed = useRef('');
  const typingTimer = useRef(0);
  const wheelAt = useRef(0);
  function wheel(event: WheelEvent<HTMLCanvasElement>) {
    const size = meta.current; const point = toDevice(event);
    if (!interactive || !size || !point || performance.now() - wheelAt.current < WHEEL_MS) return;
    wheelAt.current = performance.now();
    const distance = Math.round(Math.sign(event.deltaY) * size.height * WHEEL_SHARE);
    send({ action: 'swipe', x: point.x, y: point.y, x2: point.x, y2: Math.min(size.height - 1, Math.max(0, point.y - distance)), durationMs: 200 });
  }
  function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!interactive || event.metaKey || event.ctrlKey || event.altKey) return;
    const flushTyped = () => { if (typed.current) send({ action: 'text', text: typed.current }); typed.current = ''; };
    const keys: Record<string, 'enter' | 'delete' | 'back'> = ios ? { Enter: 'enter', Backspace: 'delete' } : { Enter: 'enter', Backspace: 'delete', Escape: 'back' };
    if (keys[event.key]) { event.preventDefault(); clearTimeout(typingTimer.current); flushTyped(); send({ action: 'key', key: keys[event.key] }); return; }
    if (event.key.length !== 1 || /[\x00-\x1F\x7F]/.test(event.key)) return;
    onTyping();
    event.preventDefault();
    typed.current += event.key;
    clearTimeout(typingTimer.current); typingTimer.current = window.setTimeout(flushTyped, TYPING_MS);
  }

  return { wheel, keyDown };
}
