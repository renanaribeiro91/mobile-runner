import { useRef, type KeyboardEvent, type WheelEvent } from 'react';
import { WHEEL_MS, WHEEL_SHARE } from '../constants/use-device-keys.constants.ts';
import { useWheelFinger } from './use-wheel-finger';
import type { Options } from '../types/use-device-keys.types';

/** The computer's keyboard and wheel, on the device. */
export function useDeviceKeys({ interactive, ios, size: meta, live, toDevice, send, onTyping }: Options) {
  const typed = useRef('');
  const typing = useRef(0);
  const wheelAt = useRef(0);
  const finger = useWheelFinger({ live, size: meta });
  function wheel(event: WheelEvent<HTMLCanvasElement>) {
    const size = meta.current; const point = toDevice(event);
    // With a button held the finger is already on the screen.
    if (!interactive || !size || !point || event.buttons) return;
    if (live.available.current) { finger.drag(event, point); return; }
    if (performance.now() - wheelAt.current < WHEEL_MS) return;
    wheelAt.current = performance.now();
    const distance = Math.round(Math.sign(event.deltaY) * size.height * WHEEL_SHARE);
    void send({ action: 'swipe', x: point.x, y: point.y, x2: point.x, y2: Math.min(size.height - 1, Math.max(0, point.y - distance)), durationMs: 200 });
  }
  /** The first letter goes at once; the ones typed while it is on its way go together when it arrives, so a fast hand never leaves the device behind. */
  function flushTyped() {
    const text = typed.current; typed.current = '';
    if (!text) return;
    typing.current++;
    void send({ action: 'text', text }).finally(() => { if (!--typing.current) flushTyped(); });
  }
  function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!interactive || event.metaKey || event.ctrlKey || event.altKey) return;
    const keys: Record<string, 'enter' | 'delete' | 'back'> = ios ? { Enter: 'enter', Backspace: 'delete' } : { Enter: 'enter', Backspace: 'delete', Escape: 'back' };
    if (keys[event.key]) { event.preventDefault(); flushTyped(); void send({ action: 'key', key: keys[event.key] }); return; }
    if (event.key.length !== 1 || /[\x00-\x1F\x7F]/.test(event.key)) return;
    onTyping();
    event.preventDefault();
    typed.current += event.key;
    if (!typing.current) flushTyped();
  }

  return { wheel, /** A press begins: the wheel's finger is lifted and what was typed goes before it. */ settle: () => { finger.lift(); flushTyped(); }, keyDown };
}
