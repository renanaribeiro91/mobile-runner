import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { clearStaleAvdLock } from '../../../../../../src/contexts/devices/infrastructure/android/emulator/avd.mjs';

async function avdWithLock(t, pid) {
  const avdHome = path.join(await fixture(t), 'avd');
  const lock = path.join(avdHome, 'phone.avd/hardware-qemu.ini.lock');
  await mkdir(path.dirname(lock), { recursive: true });
  await writeFile(lock, `${pid}`);
  return { avdHome, lock };
}

test('trava deixada por emulador que caiu, com o pid reaproveitado por outro programa, é removida', { skip: process.platform === 'win32' }, async t => {
  const { avdHome, lock } = await avdWithLock(t, 4242);
  assert.equal(await clearStaleAvdLock('phone', { avdHome, isEmulator: async () => false }), true);
  assert.equal(existsSync(lock), false);
});

test('trava de emulador que ainda roda fica', { skip: process.platform === 'win32' }, async t => {
  const { avdHome, lock } = await avdWithLock(t, 4242);
  assert.equal(await clearStaleAvdLock('phone', { avdHome, isEmulator: async () => true }), false);
  assert.equal(existsSync(lock), true);
});

test('sem trava, nada a limpar', { skip: process.platform === 'win32' }, async t => {
  assert.equal(await clearStaleAvdLock('phone', { avdHome: path.join(await fixture(t), 'avd') }), false);
});
