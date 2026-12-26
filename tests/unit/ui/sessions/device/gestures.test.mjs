import test from 'node:test';
import assert from 'node:assert/strict';
import { latestPerFrame } from '../../../../../ui/src/features/sessions/device/touch/model/latest-per-frame.ts';
import { releaseGesture } from '../../../../../ui/src/features/sessions/device/touch/model/release-gesture.ts';

test('a released press is a tap when it did not move, and the whole path otherwise', () => {
  const press = { start: { x: 10, y: 10 }, last: { x: 10, y: 10 }, at: 0, live: false, path: [{ x: 10, y: 10, t: 0 }] };
  assert.deepEqual(releaseGesture(press, { x: 10, y: 10 }, 80), { action: 'tap', x: 10, y: 10 });
  const swipe = releaseGesture(press, { x: 10, y: 300 }, 200);
  assert.equal(swipe.action, 'swipe');
  assert.equal(swipe.durationMs, 200);
  assert.deepEqual(swipe.path, [{ x: 10, y: 10, t: 0 }, { x: 10, y: 300, t: 200 }]);
});

test('one send in flight, and only the newest value waits for it', async () => {
  const frames = [];
  globalThis.requestAnimationFrame = run => frames.push(run);
  globalThis.cancelAnimationFrame = () => {};
  const sent = [];
  let answer;
  const moves = latestPerFrame(value => new Promise(resolve => { sent.push(value); answer = resolve; }));
  const frame = () => { for (const run of frames.splice(0)) run(); };
  moves.push(1); moves.push(2); frame();
  moves.push(3); frame();
  moves.push(4); frame();
  assert.deepEqual(sent, [2]);
  answer(); await new Promise(setImmediate); frame();
  assert.deepEqual(sent, [2, 4]);
});
