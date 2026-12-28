import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { appPid } from '../../../../../../src/contexts/devices/infrastructure/android/app/android-app.mjs';
import { simulatorAppRunning } from '../../../../../../src/contexts/devices/infrastructure/ios/simulator/window/simulator.mjs';
import { avdImageSdk } from '../../../../../../src/contexts/devices/infrastructure/android/emulator/avd.mjs';

const timeout = () => Object.assign(new Error('timed out'), { killed: true, code: null });
const exited = () => Object.assign(new Error('exit 1'), { code: 1 });
const sequence = (...steps) => async () => { const step = steps.shift(); if (step instanceof Error) throw step; return step; };

test('a timeout on a loaded emulator is retried instead of reported as a crash', async () => {
  assert.equal(await appPid('adb', 'emulator-5554', 'a.b', sequence(timeout(), timeout(), '4242\n')), '4242');
});

test('pidof exiting 1 means the app is not running, with no retry', async () => {
  const calls = [];
  const exec = async (...args) => { calls.push(args); throw exited(); };
  assert.equal(await appPid('adb', 'emulator-5554', 'a.b', exec), '');
  assert.equal(calls.length, 1);
});

test('a device that never answers ends as not running after three tries', async () => {
  let calls = 0;
  const exec = async () => { calls += 1; throw timeout(); };
  assert.equal(await appPid('adb', 'emulator-5554', 'a.b', exec), '');
  assert.equal(calls, 3);
});

test('a simulator app listed without a pid has exited and is not running', () => {
  const listing = 'PID\tStatus\tLabel\n-\t0\tUIKitApplication:a.b[1234][rb-legacy]\n812\t0\tcom.apple.SpringBoard\n';
  assert.equal(simulatorAppRunning(listing, 'a.b'), false);
  assert.equal(simulatorAppRunning(listing.replace('-\t0\tUIKit', '901\t0\tUIKit'), 'a.b'), true);
  assert.equal(simulatorAppRunning(listing, 'other.app'), false);
});

test('o aparelho virtual usa o SDK que tem a imagem dele; sem imagem em nenhum, falta o sistema', async t => {
  const root = await fixture(t);
  const own = path.join(root, 'own'), managed = path.join(root, 'managed'), avdHome = path.join(root, 'avd');
  const sysdir = 'system-images/android-36/google_apis/arm64-v8a/';
  await mkdir(path.join(avdHome, 'mobile-runner-36.avd'), { recursive: true });
  await mkdir(own, { recursive: true });
  await writeFile(path.join(avdHome, 'mobile-runner-36.avd/config.ini'), `abi.type=arm64-v8a\nimage.sysdir.1=${sysdir}\n`);
  assert.equal(await avdImageSdk('mobile-runner-36', [own, managed], avdHome), null);
  await mkdir(path.join(managed, sysdir), { recursive: true });
  assert.equal(await avdImageSdk('mobile-runner-36', [own, managed], avdHome), managed);
  await mkdir(path.join(own, sysdir), { recursive: true });
  assert.equal(await avdImageSdk('mobile-runner-36', [own, managed], avdHome), own);
});

test('outro app cujo nome começa igual (a versão de testes) não conta como o app aberto', () => {
  assert.equal(simulatorAppRunning('901\t0\tUIKitApplication:a.b.dev[1234][rb-legacy]\n', 'a.b'), false);
  assert.equal(simulatorAppRunning('901\t0\tUIKitApplication:a.b.dev[1234][rb-legacy]\n', 'a.b.dev'), true);
});
