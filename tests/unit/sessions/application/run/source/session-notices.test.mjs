import test from 'node:test';
import assert from 'node:assert/strict';
import { liveIssueNotice } from '../../../../../../src/contexts/sessions/application/run/source/source-sync.mjs';
import { reachCause } from '../../../../../../src/contexts/sessions/application/run/routing/device/device-reach.mjs';

const lan = { kind: 'ipv4', host: '192.168.0.10', bind: '192.168.0.10' };
const other = { kind: 'ipv4', host: '10.1.1.5', bind: '10.1.1.5' };
const resolves = async () => true;

test('Android por cabo nunca recebe causa de rede, mesmo com o endereço do Mac diferente agora', async () => {
  const cable = { kind: 'adb-reverse', host: '127.0.0.1', bind: '127.0.0.1' };
  assert.equal(await reachCause({ was: cable, deviceHost: async () => other, hostResolves: resolves }), null);
  assert.equal(await reachCause({ was: cable, deviceHost: async () => ({ kind: 'none' }), hostResolves: resolves }), null);
});

test('pela rede o endereço que mudou ou sumiu continua sendo a causa dita', async () => {
  assert.equal((await reachCause({ was: lan, deviceHost: async () => other, hostResolves: resolves }))[0], 'DEVICE_HOST_CHANGED');
  assert.equal((await reachCause({ was: lan, deviceHost: async () => ({ kind: 'none' }), hostResolves: resolves }))[0], 'DEVICE_LAN_MISSING');
  assert.equal((await reachCause({ was: lan, deviceHost: async () => lan, hostResolves: resolves }))[0], 'DEVICE_NO_REQUESTS');
});

test('alteração que pede reinício e falha da sincronização avisam com o arquivo e a ação; arquivo secreto não é nomeado', () => {
  const restart = liveIssueNotice({ eventCode: 'LIVE_RESTART_REQUIRED', relative: 'angular.json' });
  assert.equal(restart.code, 'LIVE_RESTART_REQUIRED');
  assert.match(restart.message, /^angular\.json: Esta alteração só vale depois de iniciar a sessão de novo/);
  assert.equal(liveIssueNotice({ eventCode: 'LIVE_RESTART_REQUIRED', relative: '.env' }).message.startsWith('Esta alteração'), true);
  const failed = liveIssueNotice({ eventCode: 'EACCES', relative: 'src/app.ts' });
  assert.equal(failed.code, 'LIVE_SYNC_FAILED');
  assert.match(failed.message, /^src\/app\.ts: O Live Reload não conseguiu aplicar/);
  assert.match(liveIssueNotice({ eventCode: 'LIVE_SOURCE_SYMLINK', relative: 'a/b' }).message, /link ou arquivo especial/);
  assert.equal(liveIssueNotice({ eventCode: 'LIVE_SOURCE_BRANCH_CHANGED' }).code, 'LIVE_SOURCE_BRANCH_CHANGED');
});
