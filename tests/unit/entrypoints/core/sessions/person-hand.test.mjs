import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionControl } from '../../../../../src/entrypoints/core/sessions/control/channel/session-control.mjs';
import { capabilitiesText } from '../../../../../src/entrypoints/mcp/presentation/device-text.mjs';
import { deviceControlCommands } from '../../../../../src/entrypoints/core/commands/devices/device-control.commands.mjs';

const IPHONE = 'iphone:11111111-2222-3333-4444-555555555555', SIMULATOR = '11111111-2222-4333-8444-555555555555';

function session(device, { state = 'ready', shown = false, preparing = false } = {}) {
  const page = [], simulator = [], iphone = [], native = [], opened = [];
  const wda = { state: () => state, warm() { opened.push('warm'); }, stop: async () => {}, failure: () => undefined, reason: () => '' };
  const adapters = () => ({ native: { state: () => state, tap: async (_, args) => { native.push(args.at); } }, warm: () => wda.warm(), close: async () => {}, screen: async () => ({ size: { width: 300, height: 600 } }) });
  const core = {
    sessions: { coordinator: { get: () => ({ id: 's', platform: 'ios', ...(preparing ? { state: 'STARTING', readyDevice: { id: device } } : { state: 'RUNNING', device: { id: device } }) }), states: () => [], agentOf: () => ({ link: () => ({ command: async (_, { expression }) => { page.push(expression); return { result: { value: { ok: true } } }; } }), listening: () => true }), pageOf: () => undefined } },
    screens: { wantedScreens: new Set(['s']), screens: new Map([['s', { pictureSize: () => ({ width: 300, height: 600 }) }]]) },
    simulators: { warm() {}, canTouch: () => device === SIMULATOR, touch: async (...finger) => { simulator.push(finger); } },
    iphones: { canTouch: () => shown && device === IPHONE, touch: async (...finger) => { iphone.push(finger); } },
    iphoneAgent: { physicalWda: () => wda, simulatorWda: () => wda }, adapters: { physicalIosAdapters: adapters, iosSimulatorAdapters: adapters },
    known: { noticesOf: async () => [] }, notes: { activityLog: async () => {}, agentNote: async () => {} }, window: { emit() {} },
  };
  core.control = createSessionControl(core);
  return { core, commands: deviceControlCommands(core), page, simulator, iphone, native, opened };
}
const person = { by: 'person' }, tap = { sessionId: 's', action: 'tap', at: { x: 30, y: 60 }, check: false };

test('iPhone que mostra a própria tela: o dedo da pessoa e o Início vão direto a ela, sem página nem automatizador', async () => {
  const { commands, iphone, page, opened } = session(IPHONE, { shown: true });
  await commands['device.touch']({ sessionId: 's', phase: 'down', x: 30, y: 60 }, person);
  await commands['device.act']({ sessionId: 's', action: 'press', key: 'home', check: false }, person);
  assert.deepEqual(iphone[0], [IPHONE, 'down', 30, 60]);
  assert.equal(iphone.at(-1)[1], 'up');
  assert.deepEqual([page, opened], [[], []]);
});

test('iPhone com a chave do agente desligada: o clique da pessoa vai à página do app e o automatizador não abre', async () => {
  const { commands, page, opened } = session(IPHONE);
  assert.equal((await commands['device.capabilities']({ sessionId: 's', open: true }, person)).liveTouch, true);
  await commands['device.act'](tap, person);
  await commands['device.touch']({ sessionId: 's', phase: 'down', x: 30, y: 60 }, person);
  assert.deepEqual(page.map(asked => /"op":"(\w+)"/.exec(asked)[1]), ['down', 'up', 'down']);
  assert.match(page[0], /"x":0\.1,"y":0\.1,"ratio":2/);
  assert.deepEqual(opened, []);
});

test('Simulador com a chave desligada: o dedo vai direto a ele, Início sobe da borda, e o automatizador não abre', async () => {
  const { commands, page, simulator, opened } = session(SIMULATOR);
  await commands['device.touch']({ sessionId: 's', phase: 'down', x: 30, y: 60 }, person);
  await commands['device.act']({ sessionId: 's', action: 'press', key: 'home' }, person);
  assert.deepEqual(simulator[0], [SIMULATOR, 'down', 30, 60]);
  assert.deepEqual([simulator[1].slice(1), simulator.at(-1)[1]], [['down', 150, 599], 'up']);
  assert.deepEqual([page, opened], [[], []]);
});

test('com a chave ligada o automatizador abre para o agente; enquanto não fica pronto, a pessoa segue tocando sem esperar', async () => {
  const waiting = session(IPHONE, { state: 'preparing' });
  await waiting.core.control.agentControl('s', true);
  assert.ok(waiting.opened.length > 0);
  await waiting.commands['device.act'](tap, person);
  assert.deepEqual([waiting.page.length, waiting.native.length], [2, 0]);
});

test('o agente continua recusado com a chave desligada', async () => {
  const { commands, page, opened } = session(IPHONE);
  await assert.rejects(() => commands['device.act'](tap, { by: 'agent' }), { code: 'AGENT_CONTROL_OFF' });
  assert.deepEqual([page, opened], [[], []]);
});

test('com o app ainda sendo preparado, o dedo da pessoa já vai direto ao iPhone e ao Simulador, e nada do agente abre', async () => {
  for (const device of [IPHONE, SIMULATOR]) {
    const { commands, core, iphone, simulator, page, opened } = session(device, { shown: true, preparing: true });
    assert.equal((await commands['device.capabilities']({ sessionId: 's', open: true }, person)).liveTouch, true);
    await commands['device.touch']({ sessionId: 's', phase: 'down', x: 30, y: 60 }, person);
    await commands['device.act']({ sessionId: 's', action: 'press', key: 'home', check: false }, person);
    assert.deepEqual((device === IPHONE ? iphone : simulator)[0], [device, 'down', 30, 60]);
    await assert.rejects(async () => commands['device.touch']({ sessionId: 's', phase: 'down', x: 30, y: 60 }, { by: 'agent' }), { code: 'SESSION_NOT_LIVE' });
    assert.equal(core.control.controls.peek('s'), undefined);
    assert.deepEqual([page, opened], [[], []]);
  }
});

test('com a chave desligada e o app ainda sendo preparado, o agente lê que falta a permissão, sem erro', async () => {
  const { commands, opened } = session(IPHONE, { preparing: true });
  const said = capabilitiesText(await commands['device.capabilities']({ sessionId: 's' }, { by: 'agent' }));
  assert.match(said, /Plataforma ios · estado off\nA pessoa não deu permissão/);
  assert.deepEqual(opened, []);
});

test('Android com o app ainda sendo preparado: o toque abre no aparelho que já está na tela e é o mesmo controle quando o app abre', async () => {
  const touched = [], opened = [];
  let live = { id: 's', platform: 'android', state: 'STARTING', readyDevice: { id: 'emulator-5554' } };
  const core = {
    sessions: { coordinator: { get: () => live, states: () => [], agentOf: () => undefined } }, screens: { wantedScreens: new Set(['s']), screens: new Map() },
    adapters: { androidAdapters: (_, device) => { opened.push(device); return { native: { state: () => 'ready', liveTouch: () => true, touch: async (...finger) => { touched.push(finger); } } }; } },
    known: { noticesOf: async () => [] }, notes: { activityLog: async () => {}, agentNote: async () => {} }, window: { emit() {} },
  };
  core.control = createSessionControl(core);
  const commands = deviceControlCommands(core), down = { sessionId: 's', phase: 'down', x: 1, y: 2 };
  assert.equal((await commands['device.capabilities']({ sessionId: 's', open: true }, person)).liveTouch, true);
  await commands['device.touch'](down, person);
  await assert.rejects(async () => commands['device.touch'](down, { by: 'agent' }), { code: 'SESSION_NOT_LIVE' });
  live = { ...live, state: 'RUNNING', device: { id: 'emulator-5554' } };
  await commands['device.touch'](down, person);
  assert.deepEqual([touched.length, opened], [2, ['emulator-5554']]);
  live = { ...live, state: 'STOPPING', device: undefined };
  await assert.rejects(async () => commands['device.touch'](down, person), { code: 'SESSION_NOT_LIVE' });
});
