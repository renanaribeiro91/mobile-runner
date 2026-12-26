import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppWatch } from '../../../../../../src/contexts/sessions/application/run/app/watch/app-watch.mjs';
import { createDeviceAway } from '../../../../../../src/contexts/sessions/application/run/device/device-away.mjs';
import { androidInstallFailure } from '../../../../../../src/contexts/devices/infrastructure/connection/failures/device-failures.mjs';
import { RunnerError } from '../../../../../../src/shared/domain/errors/errors.mjs';

const tick = ms => new Promise(resolve => setTimeout(resolve, ms));
const subject = (devices = {}) => {
  const said = [], entry = { controller: new AbortController() };
  return { said, entry, ...createDeviceAway({ devices, phase: async (_entry, code, _message, level) => { said.push([code, level]); }, awayPollMs: 2 }) };
};

for (const [platform, id] of [['android', 'R58M'], ['android', '192.168.0.7:5555'], ['ios', 'iphone:0000-1111']]) {
  test(`o aparelho some no meio da instalação (${platform}, ${id}): a sessão avisa uma vez, espera e instala de novo quando ele volta`, async () => {
    let gone = 5, tries = 0;
    const { said, entry, whileConnected } = subject({ devicePresent: async () => --gone < 0 });
    const done = await whileConnected(entry, platform, id, async () => { if (++tries === 1) throw new RunnerError('APP_INSTALL_FAILED'); return 'aberto'; });
    assert.equal(done, 'aberto');
    assert.deepEqual(said, [['DEVICE_AWAY', 'warn'], ['DEVICE_AWAY', undefined]]);
  });
}

test('a conexão pisca e já voltou: o passo é refeito sem nada na tela', async () => {
  let tries = 0;
  const { said, entry, whileConnected } = subject({ devicePresent: async () => true });
  assert.equal(await whileConnected(entry, 'ios', 'iphone:a', async () => { if (++tries < 3) throw new RunnerError('IOS_CONNECTION_LOST'); return tries; }), 3);
  assert.deepEqual(said, []);
});

test('um erro que não é de conexão, com o aparelho presente, continua sendo dito na hora', async () => {
  const { entry, whileConnected } = subject({ devicePresent: async () => true });
  let tries = 0;
  await assert.rejects(whileConnected(entry, 'android', 'R58M', async () => { tries++; throw new RunnerError('DEVICE_STORAGE_FULL'); }), { code: 'DEVICE_STORAGE_FULL' });
  assert.equal(tries, 1);
});

test('Parar encerra a espera pelo aparelho', async () => {
  const { entry, whileConnected } = subject({ devicePresent: async () => false });
  const waiting = whileConnected(entry, 'ios', 'iphone:a', async () => { throw new RunnerError('DEVICE_UNREACHABLE'); });
  setTimeout(() => entry.controller.abort(), 10);
  await assert.rejects(waiting, { name: 'AbortError' });
});

test('as frases do adb para cabo solto ou aparelho voltando contam como conexão, não como app ruim', () => {
  for (const stderr of ["adb: device 'R58M' not found", 'adb: device offline', 'error: closed', 'adb: no devices/emulators found']) assert.equal(androidInstallFailure({ stderr }).code, 'DEVICE_UNREACHABLE', stderr);
});

test('o cabo do Android pisca sem ninguém ver: as rotas que sumiram voltam sozinhas, e param com a sessão', async () => {
  const open = new Set(), entry = {};
  const devices = { reversePort: async (_id, port) => { open.add(port); return async () => { open.delete(port); }; }, reversedPorts: async () => [...open] };
  const { reverse } = createAppWatch({ devices, reverseKeepMs: 3 });
  const undo = [await reverse(entry, 'R58M', 14200), await reverse(entry, 'R58M', 14201)];
  open.clear();
  await tick(40);
  assert.deepEqual([...open].sort(), [14200, 14201]);
  for (const close of undo) await close();
  await tick(20);
  assert.equal(open.size, 0);
  assert.equal(entry.reverseKeeper, null);
});
