import test from 'node:test';
import assert from 'node:assert/strict';
import { androidLocked } from '../../src/contexts/devices/infrastructure/android/android-app.mjs';
import { waitWhileLocked } from '../../src/contexts/devices/infrastructure/device-lock.mjs';

test('Android bloqueado só quando o sistema diz; sem a linha, ou com adb falhando, conta como desbloqueado', async () => {
  const answer = text => async () => text;
  assert.equal(await androidLocked('adb', 'emulator-5554', answer('  mShowingLockscreen=true mShowingDream=false')), true);
  assert.equal(await androidLocked('adb', 'emulator-5554', answer('    mDreamingLockscreen=true')), true);
  assert.equal(await androidLocked('adb', 'emulator-5554', answer('  mShowingLockscreen=false mDreamingLockscreen=false')), false);
  assert.equal(await androidLocked('adb', 'emulator-5554', answer('')), false);
  assert.equal(await androidLocked('adb', 'emulator-5554', async () => { throw new Error('offline'); }), false);
});

test('aparelho bloqueado avisa uma vez, espera desbloquear e segue; desbloqueado não avisa', async () => {
  const states = [true, true, false];
  let told = 0;
  await waitWhileLocked(async () => states.shift(), { onLocked: () => { told++; }, intervalMs: 1 });
  assert.equal(told, 1);
  await waitWhileLocked(async () => false, { onLocked: () => { told++; }, intervalMs: 1 });
  assert.equal(told, 1);
});

test('bloqueado além do limite falha com o código que explica; Parar encerra a espera', async () => {
  await assert.rejects(waitWhileLocked(async () => true, { code: 'ANDROID_DEVICE_LOCKED', timeoutMs: 5, intervalMs: 2 }), { code: 'ANDROID_DEVICE_LOCKED' });
  const controller = new AbortController();
  const waiting = waitWhileLocked(async () => true, { code: 'ANDROID_DEVICE_LOCKED', signal: controller.signal, intervalMs: 50 });
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
});
