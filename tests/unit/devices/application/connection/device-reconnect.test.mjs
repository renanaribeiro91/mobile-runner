import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceReconnect } from '../../../../../src/contexts/devices/application/connection/device-reconnect.mjs';

const setup = ({ onRelease, onDrop, onBegin, wants = true } = {}) => {
  const calls = [];
  const session = { state: 'RUNNING', platform: 'ios', device: { id: 'UDID-1' } };
  const reconnect = createDeviceReconnect({
    live: () => session,
    stopScreen: id => calls.push(['stopScreen', id]),
    releasePrepared: async id => { calls.push(['release', id]); await onRelease?.(session); },
    drop: async id => { calls.push(['drop', id]); await onDrop?.(session); },
    prepare: (id, platform, device) => calls.push(['prepare', id, platform, device]),
    wantsScreen: () => wants,
    beginScreen: async id => { calls.push(['beginScreen', id]); await onBegin?.(session); },
    notify: id => calls.push(['notify', id]),
  });
  return { calls, session, reconnect };
};

test('o aparelho volta: o controle recomeça do zero, a tela volta e a janela é avisada', async () => {
  const { calls, reconnect } = setup();
  await reconnect('s1');
  assert.deepEqual(calls.map(call => call[0]), ['stopScreen', 'release', 'drop', 'prepare', 'beginScreen', 'notify']);
});

test('Parar no meio da reconexão: nenhum controle nem tela nova depois de cada espera', async () => {
  for (const [stage, options] of [['soltar o preparado', { onRelease: session => { session.state = 'STOPPING'; } }], ['fechar o controle', { onDrop: session => { session.state = 'STOPPED'; } }]]) {
    const { calls, reconnect } = setup(options);
    await reconnect('s1');
    assert.equal(calls.some(call => ['prepare', 'beginScreen', 'notify'].includes(call[0])), false, `parou ao ${stage}`);
  }
  const late = setup({ onBegin: session => { session.state = 'STOPPING'; } });
  await late.reconnect('s1');
  assert.equal(late.calls.some(call => call[0] === 'notify'), false, 'parou enquanto a tela abria: ninguém é avisado');
  assert.deepEqual(late.calls.slice(-3).map(call => call[0]), ['stopScreen', 'release', 'drop'], 'e o que abriu fecha');
});

test('sessão que já não está ativa não faz nada', async () => {
  const { calls, session, reconnect } = setup();
  session.state = 'STOPPED';
  await reconnect('s1');
  assert.deepEqual(calls, []);
});
