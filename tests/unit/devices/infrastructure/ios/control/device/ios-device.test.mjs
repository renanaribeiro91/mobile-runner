import test from 'node:test';
import assert from 'node:assert/strict';
import { OPS } from '../../../../../../../src/contexts/devices/application/session/control/device-control.constants.mjs';
import { createDeviceControl } from '../../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createIosDevice } from '../../../../../../../src/contexts/devices/infrastructure/ios/control/device/ios-device.mjs';

const WDA_OPS = ['observe', 'tap', 'long_press', 'type', 'clear', 'scroll', 'swipe', 'drag', 'press', 'screenshot'];
const noteAs = (calls, name) => Object.fromEntries(WDA_OPS.map(op => [op, async () => { calls.push(`${name}.${op}`); return op === 'observe' ? { screen: { w: 10, h: 10 }, nodes: [{ role: 'text', name: name, rect: { x: 0, y: 0, w: 5, h: 5 }, source: name === 'mirroring' ? 'ocr' : 'native' }] } : undefined; }]));

function setup({ failure, tapFails } = {}) {
  const calls = [], holder = { failure };
  const native = { ...noteAs(calls, 'wda'), observesWeb: false, state: () => 'ready', unsupported: { navigate: 'só na página' } };
  if (tapFails) native.tap = async () => { throw tapFails; };
  const mirroring = { ...noteAs(calls, 'mirroring'), mode: () => 'mirroring', state: () => 'ready', probe: async () => { calls.push('probe'); }, unsupported: { navigate: 'sem endereço' },
    degraded: { observe: 'lê por OCR', tap: 'usa a janela' } };
  delete mirroring.screenshot;
  const pair = createIosDevice({ wda: { failure: () => holder.failure }, native, mirroring, ops: OPS });
  return { calls, holder, pair, control: createDeviceControl({ native: pair.native, platform: 'ios' }) };
}

test('com o agente do aparelho tudo vai a ele e o modo é wda', async () => {
  const { calls, control } = setup();
  assert.equal(control.capabilities().mode, 'wda');
  assert.equal(control.capabilities().ops.tap.via, 'native');
  await control.observe();
  assert.deepEqual(calls, ['wda.observe']);
});

test('o agente do aparelho avisa que está aberto na rede enquanto roda, com cabo ou sem, e deixa de avisar no Mirroring', () => {
  assert.equal(setup().control.capabilities().openOnNetwork, true);
  assert.equal('openOnNetwork' in setup({ failure: Object.assign(new Error(), { code: 'WDA_NO_SIGNING_TEAM' }) }).control.capabilities(), false);
});

test('assinatura impossível: a sessão passa ao iPhone Mirroring, o modo e o motivo aparecem e cada op diz o que é limitado ou não existe', async () => {
  const { calls, control } = setup({ failure: Object.assign(new Error(), { code: 'WDA_NO_SIGNING_TEAM' }) });
  const report = control.capabilities();
  assert.equal(report.mode, 'mirroring');
  assert.equal(report.modeReason, 'WDA_NO_SIGNING_TEAM');
  assert.deepEqual({ via: report.ops.observe.via, degraded: report.ops.observe.degraded, reason: report.ops.observe.reason }, { via: 'native', degraded: true, reason: 'lê por OCR' });
  assert.equal(report.ops.tap.degraded, true);
  assert.equal(report.ops.navigate.via, null);
  assert.equal(report.ops.navigate.reason, 'sem endereço');
  assert.equal(report.ops.screenshot.via, null, 'o que o Mirroring não tem some da lista');
  const seen = await control.observe();
  assert.match(seen.text, /ocr/);
  assert.deepEqual(calls.filter(call => call !== 'probe'), ['mirroring.observe']);
  assert.ok(calls.includes('probe'));
});

test('uma op que esbarra na falha de assinatura muda a sessão para o Mirroring e repete lá; outra falha (aparelho bloqueado) sobe sem mudar de modo', async () => {
  const signed = setup({ tapFails: Object.assign(new Error(), { code: 'WDA_SIGNING_FAILED' }) });
  await signed.control.observe();
  await signed.control.send('tap', { at: { x: 1, y: 1 }, check: false });
  assert.equal(signed.control.capabilities().mode, 'mirroring');
  assert.ok(signed.calls.includes('mirroring.tap'));
  const locked = setup({ tapFails: Object.assign(new Error(), { code: 'IOS_DEVICE_LOCKED' }) });
  await assert.rejects(locked.control.send('tap', { at: { x: 1, y: 1 }, check: false }), { code: 'IOS_DEVICE_LOCKED' });
  assert.equal(locked.control.capabilities().mode, 'wda');
});

test('sem o agente do iOS o aparelho cai no Mirroring', async () => {
  const { control } = setup({ failure: Object.assign(new Error(), { code: 'WDA_NO_SIGNING_TEAM' }) });
  assert.equal(control.capabilities().mode, 'mirroring');
});

test('a página da WebView é lida com o agente e some no Mirroring, com o motivo', async () => {
  const calls = [], holder = { failure: undefined };
  const web = { observe: async () => ({ nodes: [] }), tap: async () => {}, unsupported: { x: 'y' } };
  const native = { ...noteAs(calls, 'wda'), observesWeb: true, state: () => 'ready' };
  const mirroring = { ...noteAs(calls, 'mirroring'), state: () => 'ready', probe: async () => {}, unsupported: {} };
  const pair = createIosDevice({ wda: { failure: () => holder.failure }, native, web, mirroring, ops: OPS });
  assert.equal(typeof pair.web.observe, 'function');
  assert.equal(pair.native.observesWeb, true);
  holder.failure = Object.assign(new Error(), { code: 'WDA_SIGNING_FAILED' });
  assert.equal(pair.web.observe, undefined);
  assert.match(pair.web.unsupported.observe, /Sem o agente do iOS/);
  assert.equal(pair.native.observesWeb, false);
});

test('depois do Mirroring, o agente do aparelho é tentado de novo e a sessão volta a ele quando abre', () => {
  const clock = { at: 0 }, holder = { failure: Object.assign(new Error(), { code: 'WDA_SIGNING_FAILED' }), state: 'failed', warms: 0 };
  const native = { state: () => holder.state }, mirroring = { state: () => 'ready', probe: async () => {} };
  const { native: device } = createIosDevice({ wda: { failure: () => holder.failure, warm: () => { holder.warms++; } }, native, mirroring, ops: [], now: () => clock.at });
  assert.equal(device.mode(), 'mirroring');
  assert.equal(holder.warms, 0);
  clock.at = 5 * 60 * 1000;
  assert.equal(device.mode(), 'mirroring');
  assert.equal(holder.warms, 1);
  holder.failure = undefined; holder.state = 'ready';
  assert.equal(device.mode(), 'wda');
});

test('no iPhone físico o toque do agente também espera a notificação sair e sabe recolher o teclado', async () => {
  const { calls, pair, control } = setup();
  assert.equal(pair.native.clearOfBanner, undefined);
  const native = { ...noteAs(calls, 'wda'), state: () => 'ready', clearOfBanner: async () => { calls.push('espera'); }, dismissKeyboard: async () => { calls.push('teclado'); } };
  const real = createIosDevice({ wda: { failure: () => undefined }, native, mirroring: {}, ops: OPS });
  const agent = createDeviceControl({ native: real.native, platform: 'ios' });
  await agent.send('tap', { at: { x: 1, y: 1 }, check: false });
  await real.native.dismissKeyboard();
  assert.deepEqual(calls, ['espera', 'wda.tap', 'teclado']);
  assert.equal(control.capabilities().ops.clearOfBanner, undefined);
});
