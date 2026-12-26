import test from 'node:test';
import assert from 'node:assert/strict';
import { androidLocked } from '../../../../../../src/contexts/devices/infrastructure/android/app/android-app.mjs';
import { RunnerError } from '../../../../../../src/shared/domain/errors/errors.mjs';
import { retryWhileLocked, waitWhileLocked } from '../../../../../../src/contexts/devices/infrastructure/connection/lock/device-lock.mjs';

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

test('bloqueado por muito tempo não vira erro: segue quando desbloquear; só quem não pode esperar tem limite; Parar encerra a espera', async () => {
  let looks = 0;
  await waitWhileLocked(async () => ++looks < 2000, { sleep: async () => {} });
  assert.equal(looks, 2000);
  let calls = 0, told = 0;
  const opened = await retryWhileLocked(async () => { if (++calls < 40) throw new RunnerError('IOS_DEVICE_LOCKED'); return 'aberto'; }, 'APP_LAUNCH_FAILED', { onLocked: () => { told++; }, intervalMs: 0 });
  assert.deepEqual([opened, calls, told], ['aberto', 40, 39]);
  await assert.rejects(waitWhileLocked(async () => true, { limitMs: 4, intervalMs: 2, sleep: async () => {} }), { code: 'DEVICE_LOCKED' });
  const controller = new AbortController();
  const waiting = waitWhileLocked(async () => true, { signal: controller.signal, intervalMs: 50 });
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
});
