import test from 'node:test';
import assert from 'node:assert/strict';
import { viewOf } from '../../../../../../src/contexts/devices/domain/identity/view/device-view.mjs';

// One table for every kind of device: the adapter's capability decides, and what is not offered always says why.
const cases = [
  ['android', 'ATTACHED', false, true],
  ['android', 'ATTACHED', true, true],
  ['ios', 'ATTACHED', false, true],
  ['ios', 'ATTACHED', true, false],
  ...['BOOTABLE', 'IMAGE_MISSING', 'DISCONNECTED', 'UNAVAILABLE', 'UNAUTHORIZED', 'OFFLINE'].flatMap(state => [['android', state, false, false], ['android', state, true, false], ['ios', state, false, false], ['ios', state, true, false]]),
];
for (const [platform, state, physical, available] of cases) {
  test(`Ver tela: ${platform} ${physical ? 'físico' : 'virtual'} ${state}`, () => {
    const view = viewOf({ platform, state, physical });
    assert.equal(view.available, available);
    if (!available) assert.ok(view.reason.length > 10 && !/iPhone Mirroring|WebDriver|simctl|adb/.test(view.reason), view.reason);
  });
}
