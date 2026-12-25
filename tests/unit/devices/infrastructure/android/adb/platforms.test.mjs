import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAdbDevices } from '../../../../../../src/contexts/devices/infrastructure/android/adb/android.mjs';

test('native device presence is distinct from authorization/attachment', () => {
  const devices = parseAdbDevices('List of devices attached\nemulator-5554 device\nphone unauthorized\nother offline\n');
  assert.equal(devices[0].attached, true); assert.equal(devices[1].attached, false);
  assert.deepEqual(devices.map(device => device.state), ['device', 'unauthorized', 'offline']);
});
