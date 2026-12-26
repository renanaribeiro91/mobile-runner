import test from 'node:test';
import assert from 'node:assert/strict';
import { iosDeviceFailure } from '../../../../../../src/contexts/devices/infrastructure/connection/failures/device-failures.mjs';

const code = (text, fallback = 'APP_INSTALL_FAILED') => iosDeviceFailure({ stderr: text }, fallback).code;

test('devicectl output maps to the cause the user can fix', () => {
  assert.equal(code('ERROR: Developer Mode is disabled on the device. (com.apple.dt.CoreDeviceError error 1)'), 'IOS_DEVELOPER_MODE_OFF');
  assert.equal(code('Unable to launch com.x because it has an invalid code signature, inadequate entitlements or its profile has not been explicitly trusted by the user.', 'APP_LAUNCH_FAILED'), 'IOS_DEVELOPER_APP_UNTRUSTED');
  assert.equal(code('Installation blocked: a configuration profile restriction prevents installing this app (MCProfile)'), 'IOS_INSTALL_BLOCKED_MDM');
  assert.equal(code('The device is locked.'), 'IOS_DEVICE_LOCKED');
  assert.equal(code('The device is not paired: tap Trust This Computer'), 'IOS_DEVICE_NOT_TRUSTED');
  assert.equal(code('device is unlocked but something else failed'), 'APP_INSTALL_FAILED');
  assert.equal(code('boom', 'APP_LAUNCH_FAILED'), 'APP_LAUNCH_FAILED');
});

test('a saída real do devicectl com o iPhone bloqueado é IOS_DEVICE_LOCKED, não bloqueio de MDM (o nome "kAMDMobile..." tem "MDM" dentro)', async () => {
  const { readFile } = await import('node:fs/promises');
  const real = await readFile(new URL('../../../../../fixtures/devicectl/locked-launch.txt', import.meta.url), 'utf8');
  assert.equal(code(real, 'APP_LAUNCH_FAILED'), 'IOS_DEVICE_LOCKED');
  assert.equal(code('ERROR: blocked by MDM policy'), 'IOS_INSTALL_BLOCKED_MDM');
});
