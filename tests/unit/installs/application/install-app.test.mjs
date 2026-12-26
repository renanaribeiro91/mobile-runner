import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { installProblem, platformOfFile } from '../../../../src/contexts/installs/domain/install-compat.mjs';
import { advance, metBy, newOperation, openWarning } from '../../../../src/contexts/installs/domain/install-operation.mjs';
import { ACTIVE_ORDER } from '../../../../src/contexts/installs/domain/install-operation.constants.mjs';
import { chooseTarget } from '../../../../src/contexts/devices/infrastructure/inventory/list/device-targets.mjs';
import { RunnerError } from '../../../../src/shared/domain/errors/errors.mjs';
import { errorMessages } from '../../../../src/shared/domain/errors/error-messages.mjs';
import { fixture } from '../../../support/core/helpers.mjs';
import { createInstaller } from '../../../../src/contexts/installs/application/install-app.mjs';
import { createInstallStore } from '../../../../src/contexts/installs/infrastructure/install-store.mjs';

/** What the screen derives from one `match` answer and the list it follows. */
const met = async (installer, request) => metBy(await installer.match(request), await installer.list());

const phone = { platform: 'android', abis: ['arm64-v8a', 'armeabi-v7a'], sdk: 34 };
const apk = { kind: 'apk', appId: 'br.com.exemplo.app', abis: ['arm64-v8a'], minSdk: 24 };

test('o tipo do arquivo diz a plataforma; .aab não é instalável', () => {
  assert.equal(platformOfFile('.apk'), 'android');
  assert.equal(platformOfFile('.IPA'), 'ios');
  assert.equal(platformOfFile('app'), 'ios');
  assert.equal(platformOfFile('.aab'), null);
});

test('Android: plataforma, processador e versão mínima são conferidos; o que o arquivo não diz não bloqueia', () => {
  assert.equal(installProblem(apk, phone), null);
  assert.equal(installProblem(apk, { ...phone, platform: 'ios' }), 'INSTALL_PLATFORM_MISMATCH');
  assert.equal(installProblem({ ...apk, abis: ['x86_64'] }, phone), 'INSTALL_ARCH_INCOMPATIBLE');
  assert.equal(installProblem({ ...apk, abis: [] }, phone), null, 'sem código nativo roda em qualquer processador');
  assert.equal(installProblem({ ...apk, minSdk: 35 }, phone), 'INSTALL_OS_TOO_OLD');
  assert.equal(installProblem({ ...apk, minSdk: null }, { ...phone, sdk: null }), null);
});

test('iPhone: Simulador × aparelho, .ipa, versão mínima e perfil de assinatura', () => {
  const app = { kind: 'app', simulatorBuild: true, minOs: '15.0' };
  const simulator = { platform: 'ios', physical: false, osVersion: '26.5' };
  const iphone = { platform: 'ios', physical: true, osVersion: '17.2', udid: 'AAA' };
  assert.equal(installProblem(app, simulator), null);
  assert.equal(installProblem(app, iphone), 'INSTALL_SIMULATOR_BUILD_ON_DEVICE');
  assert.equal(installProblem({ ...app, simulatorBuild: false }, simulator), 'INSTALL_DEVICE_BUILD_ON_SIMULATOR');
  assert.equal(installProblem({ kind: 'ipa' }, simulator), 'INSTALL_IPA_ON_SIMULATOR');
  assert.equal(installProblem({ kind: 'ipa', minOs: '18.0' }, iphone), 'INSTALL_OS_TOO_OLD');
  assert.equal(installProblem({ kind: 'ipa', minOs: '17.0', provisionedDevices: ['BBB'] }, iphone), 'INSTALL_DEVICE_NOT_IN_PROFILE');
  assert.equal(installProblem({ kind: 'ipa', provisionedDevices: ['AAA'] }, iphone), null);
  assert.equal(installProblem({ kind: 'ipa', provisionedDevices: null }, iphone), null, 'perfil sem lista de aparelhos: tenta instalar');
});

const ATTACHED = 'ATTACHED';
const platforms = {
  android: { file: '/x/app.apk', app: apk, facts: phone, devices: [{ id: 'emulator-5554', name: 'Pixel', state: ATTACHED }, { id: 'emulator-5556', name: 'Tablet', state: ATTACHED }, { id: 'avd:Antigo', name: 'Antigo', state: 'BOOTABLE' }] },
  ios: { file: '/x/App.app', app: { kind: 'app', appId: 'br.com.exemplo.app', simulatorBuild: true }, facts: { platform: 'ios', physical: false, osVersion: '26.0' },
    devices: [{ id: 'AAAAAAAA-0000-0000-0000-000000000001', name: 'iPhone 17', state: ATTACHED }, { id: 'AAAAAAAA-0000-0000-0000-000000000002', name: 'iPad', state: ATTACHED }, { id: 'BBBBBBBB-0000-0000-0000-000000000003', name: 'iPhone SE', state: 'BOOTABLE' }] },
};
const branchIntent = (platform, extra = {}) => ({ repositoryId: 'app', stage: 'dsv', platform, variant: '', sourceMode: 'ref', ref: 'main', ...extra });

function gate() { let open; const wait = new Promise(resolve => { open = resolve; }); return { wait, open }; }

async function setup(t, platform, overrides = {}) {
  const root = await fixture(t);
  const config = platforms[platform];
  const events = [], calls = [], order = [];
  let tick = 0;
  const devices = {
    listTargets: async asked => asked === platform ? config.devices : [],
    chooseTarget,
    deviceFacts: async () => config.facts,
    ensureTarget: async (_platform, id) => config.devices.find(item => item.id === id) ?? { id, name: id },
    installApp: async (...args) => { calls.push(['install', ...args]); order.push(`install:${args[1]}`); },
    launchApp: async (...args) => { calls.push(['launch', ...args]); return { pid: 1 }; },
    ...overrides.devices,
  };
  const coordinator = { installBranch: async () => ({ id: 'x', installed: undefined, commitSha: 'a'.repeat(40) }), ...overrides.coordinator };
  const make = () => createInstaller({ root, devices, readPackage: async () => config.app, coordinator, plan: async () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [] }),
    emit: message => events.push(message), now: () => new Date(Date.UTC(2026, 11, 7, 10, 0, tick++)), ...overrides.installer });
  return { root, events, calls, order, config, make, installer: make() };
}
const states = (events, id) => events.filter(event => event.payload.id === id).map(event => event.payload.state);

test('transições: só para a frente pelas etapas, DONE só depois de validar, e o que terminou não muda', () => {
  const at = '2026-12-07T10:00:00.000Z';
  const base = newOperation({ id: 'a', kind: 'file', platform: 'android', device: { id: 'd', name: 'D' }, source: {}, request: {} }, at);
  const cases = [];
  for (const from of [...ACTIVE_ORDER, 'DONE', 'FAILED', 'CANCELLED', 'UNKNOWN']) for (const to of [...ACTIVE_ORDER, 'DONE', 'FAILED', 'CANCELLED', 'UNKNOWN']) {
    const fromIndex = ACTIVE_ORDER.indexOf(from), toIndex = ACTIVE_ORDER.indexOf(to);
    const valid = fromIndex >= 0 && (toIndex >= 0 ? toIndex > fromIndex : to !== 'DONE' || from === 'VALIDATING');
    cases.push([from, to, valid]);
  }
  for (const [from, to, valid] of cases) {
    const call = () => advance({ ...base, state: from }, to, at);
    if (valid) assert.equal(call().state, to, `${from} -> ${to}`); else assert.throws(call, { code: 'INSTALL_TRANSITION_INVALID' }, `${from} -> ${to}`);
  }
  assert.equal(openWarning('APP_CRASHED'), 'INSTALL_OPENED_AND_CLOSED');
  assert.equal(openWarning('APP_LAUNCH_FAILED'), 'INSTALL_NOT_OPENED');
  assert.equal(openWarning(undefined), 'INSTALL_NOT_OPENED');
});

for (const platform of Object.keys(platforms)) {
  test(`${platform}: arquivo instala em etapas reais, grava antes de trabalhar e devolve o id na hora`, async t => {
    const { installer, events, calls, config, root } = await setup(t, platform);
    const device = config.devices[0];
    const created = await installer.create({ path: config.file, device: device.id });
    assert.equal(created.state, 'QUEUED');
    assert.equal(JSON.parse(await readFile(path.join(root, 'installs.json'), 'utf8')).find(item => item.id === created.id).state, 'QUEUED');
    await installer.settled(created.id);
    const [done] = await installer.list();
    assert.equal(done.state, 'DONE');
    assert.deepEqual(states(events, created.id).filter((state, index, all) => state !== all[index - 1]), ['QUEUED', 'PREPARING', 'INSTALLING', 'VALIDATING', 'DONE']);
    assert.deepEqual(calls.map(call => call[0]), ['install', 'launch']);
    assert.deepEqual(done.installed.device, { id: device.id, name: device.name });
    assert.equal(done.warning, undefined);
    assert.ok(done.log.length >= 4 && done.log.every(entry => entry.at && entry.message));
  });

  test(`${platform}: Automático escolhe o aparelho ao criar e grava antes de gerar; sem aparelho, erro claro e não TypeError`, async t => {
    const seen = [];
    const { installer, config } = await setup(t, platform, { coordinator: { installBranch: async intent => { seen.push(intent.device); return { id: 'x', commitSha: 'a'.repeat(40), installed: { appId: 'br.com.exemplo.app', device: config.devices[0], at: 'agora' } }; } } });
    const created = await installer.create({ intent: branchIntent(platform) });
    assert.deepEqual(created.device, { id: config.devices[0].id, name: config.devices[0].name });
    assert.equal(created.request.intent.device, config.devices[0].id);
    await installer.settled(created.id);
    assert.deepEqual(seen, [config.devices[0].id]);
    const empty = await setup(t, platform, { devices: { listTargets: async () => [] } });
    await assert.rejects(empty.installer.create({ intent: branchIntent(platform) }), { code: 'INSTALL_NO_DEVICE' });
    await assert.rejects(empty.installer.create({ path: empty.config.file, device: 'nao-existe' }), { code: 'DEVICE_SELECTION_REQUIRED' });
    const named = await setup(t, platform);
    await assert.rejects(named.installer.create({ intent: branchIntent(platform, { device: 'nao-existe' }) }), { code: 'DEVICE_SELECTION_REQUIRED' });
  });

  test(`${platform}: o mesmo aparelho tem uma identidade só, ligado ou desligado, e é ela que serializa as instalações`, async t => {
    const running = platform === 'android' ? { id: 'emulator-5554', name: 'Pixel', state: ATTACHED } : platforms.ios.devices[0];
    const off = platform === 'android' ? { id: 'avd:Pixel', name: 'Pixel', state: 'BOOTABLE' } : platforms.ios.devices[0];
    const identities = { 'emulator-5554': 'avd:Pixel' };
    const gates = [], order = [];
    const { installer, config } = await setup(t, platform, { devices: { listTargets: async asked => asked === platform ? [running, off] : [],
      deviceIdentity: async (_platform, id) => identities[id] ?? id, installApp: async (_platform, id) => { order.push(`start:${id}`); const hold = gate(); gates.push(hold); await hold.wait; order.push(`end:${id}`); } } });
    const first = await installer.create({ path: config.file, device: running.id });
    const second = await installer.create({ path: config.file, device: off.id, androidUser: 0 });
    assert.equal(second.key, first.key, 'avd:X e o serial do mesmo emulador contam como um aparelho');
    assert.equal(first.device.id, running.id, 'o aparelho gravado continua sendo o escolhido');
    for (let n = 0; n < 400 && !gates.length; n++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(gates.length, 1, 'a segunda espera a primeira');
    gates[0].open();
    for (let n = 0; n < 400 && gates.length < 2; n++) await new Promise(resolve => setTimeout(resolve, 5));
    gates[1].open();
    await Promise.all([first, second].map(item => installer.settled(item.id)));
    assert.deepEqual(order.map(entry => entry.split(':')[0]), ['start', 'end', 'start', 'end']);
  });

  test(`${platform}: mesmo aparelho enfileira ou devolve a ativa; aparelhos diferentes instalam juntos`, async t => {
    const gates = [], order = [];
    const { installer, config } = await setup(t, platform, { devices: { installApp: async (_platform, id) => { order.push(`start:${id}`); const hold = gate(); gates.push(hold); await hold.wait; order.push(`end:${id}`); } } });
    const [first, second] = config.devices;
    const until = async condition => { for (let n = 0; n < 400 && !condition(); n++) await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(condition()); };
    const a = await installer.create({ path: config.file, device: first.id });
    const again = await installer.create({ path: config.file, device: first.id });
    assert.equal(again.id, a.id, 'a mesma instalação para o mesmo aparelho é a que já existe');
    const queued = await installer.create({ path: config.file, device: first.id, androidUser: 0 });
    assert.notEqual(queued.id, a.id);
    const other = await installer.create({ path: config.file, device: second.id });
    await until(() => gates.length === 2);
    assert.deepEqual([...order].sort(), [`start:${first.id}`, `start:${second.id}`].sort(), 'dois aparelhos diferentes rodam juntos');
    assert.equal((await installer.list()).find(item => item.id === queued.id).state, 'QUEUED');
    for (const hold of gates) hold.open();
    await until(() => gates.length === 3);
    gates[2].open();
    await Promise.all([a, other, queued].map(item => installer.settled(item.id)));
    assert.deepEqual((await installer.list()).map(item => item.state), ['DONE', 'DONE', 'DONE']);
    assert.deepEqual(order.filter(entry => entry.endsWith(first.id)).map(entry => entry.split(':')[0]), ['start', 'end', 'start', 'end'], 'a segunda só começa depois que a primeira termina');
  });

  test(`${platform}: match diz o que o mesmo pedido encontra agora: a instalação idêntica em andamento, outro aparelho livre, o mesmo aparelho na fila e, no fim, a última idêntica`, async t => {
    const gates = [];
    const { installer, config } = await setup(t, platform, { devices: { installApp: async () => { const hold = gate(); gates.push(hold); await hold.wait; } } });
    const [first, second] = config.devices;
    const until = async condition => { for (let n = 0; n < 400 && !condition(); n++) await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(condition()); };
    const ask = device => ({ path: config.file, device });
    assert.deepEqual(await met(installer, ask(first.id)), { running: null, last: null });
    const a = await installer.create(ask(first.id));
    assert.equal((await met(installer, ask(first.id))).running.id, a.id, 'as mesmas escolhas: é a que está em andamento');
    assert.equal((await met(installer, ask(second.id))).running, null, 'outro aparelho instala em paralelo');
    assert.equal((await met(installer, { ...ask(first.id), androidUser: 0 })).running, null, 'outra escolha no mesmo aparelho não é a mesma');
    const queued = await installer.create({ ...ask(first.id), androidUser: 0 });
    assert.equal(queued.key, a.key, 'o mesmo aparelho: entra na fila da mesma chave');
    assert.equal((await installer.list()).find(item => item.id === queued.id).state, 'QUEUED');
    await until(() => gates.length === 1);
    gates[0].open();
    await installer.settled(a.id);
    await until(() => gates.length === 2);
    gates[1].open();
    await installer.settled(queued.id);
    const done = await met(installer, ask(first.id));
    assert.equal(done.running, null);
    assert.equal(done.last.id, a.id, 'terminou: reinstalar por cima é válido, e a última idêntica é a que terminou');
    assert.equal(done.last.state, 'DONE');
    const again = await installer.create(ask(first.id));
    assert.notEqual(again.id, a.id, 'depois que terminou, o mesmo pedido cria uma nova instalação');
    await until(() => gates.length === 3);
    gates[2].open();
    await installer.settled(again.id);
  });

  test(`${platform}: o pedido é o mesmo na ordem que vier e mesmo depois que a instalação aprendeu o commit e a versão`, async t => {
    const hold = gate();
    const { installer } = await setup(t, platform, { coordinator: { installBranch: async () => { await hold.wait; return { id: 'x', installed: { at: 'agora', appId: 'br.com.exemplo.app', device: { id: 'd', name: 'D' } }, commitSha: 'a'.repeat(40), appVersion: '1.4.2' }; } } });
    const created = await installer.create({ intent: branchIntent(platform) });
    const reordered = Object.fromEntries(Object.entries(branchIntent(platform)).reverse());
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal((await met(installer, { intent: reordered })).running.id, created.id, 'em andamento, com os campos em outra ordem');
    hold.open();
    await installer.settled(created.id);
    assert.equal((await met(installer, { intent: reordered })).last.id, created.id, 'a origem ganhou commit e versão, e o pedido continua o mesmo');
  });

  test(`${platform}: abrir o app recebe o cancelamento e o aviso de aparelho bloqueado, que aparece uma vez só`, async t => {
    const lock = async (_platform, _device, _file, _appId, options) => { await options.onLocked(); };
    const { installer, config, calls } = await setup(t, platform, { devices: { installApp: lock, launchApp: async (...args) => { calls.push(['launch', ...args]); await args[3].onLocked(); } } });
    const created = await installer.create({ path: config.file, device: config.devices[0].id });
    await installer.settled(created.id);
    const [, , , , options] = calls.find(call => call[0] === 'launch');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(JSON.stringify(await installer.list()).split('DEVICE_LOCKED').length - 1, 1);
  });

  test(`${platform}: abrir o app falhar não reprova a instalação; incompatível não chega ao aparelho`, async t => {
    for (const [failure, warning] of [['APP_CRASHED', 'INSTALL_OPENED_AND_CLOSED'], ['APP_LAUNCH_FAILED', 'INSTALL_NOT_OPENED'], ['IOS_DEVICE_LOCKED', 'INSTALL_NOT_OPENED']]) {
      const { installer, config } = await setup(t, platform, { devices: { launchApp: async () => { throw Object.assign(new Error(), { code: failure }); } } });
      const created = await installer.create({ path: config.file, device: config.devices[0].id });
      await installer.settled(created.id);
      const [done] = await installer.list();
      assert.equal(done.state, 'DONE', failure);
      assert.equal(done.warning, warning);
      assert.equal(done.error, undefined);
    }
    const bad = await setup(t, platform, { devices: { deviceFacts: async () => ({ platform: platform === 'android' ? 'ios' : 'android' }) } });
    const created = await bad.installer.create({ path: bad.config.file, device: bad.config.devices[0].id });
    await bad.installer.settled(created.id);
    const [failed] = await bad.installer.list();
    assert.equal(failed.state, 'FAILED');
    assert.equal(failed.error, 'INSTALL_PLATFORM_MISMATCH');
    assert.equal(bad.calls.length, 0);
    const cause = 'Signing for "App" requires a development team.';
    const named = await setup(t, platform, { coordinator: { installBranch: async () => { throw new RunnerError('NATIVE_SIGNING_NO_TEAM', { cause }); } } });
    const branch = await named.installer.create({ intent: branchIntent(platform) });
    await named.installer.settled(branch.id);
    const [reported] = await named.installer.list();
    assert.equal(reported.error, 'NATIVE_SIGNING_NO_TEAM');
    assert.equal(reported.errorDetail, cause);
    assert.equal(reported.log.at(-1).message, `${errorMessages.NATIVE_SIGNING_NO_TEAM} Causa: ${cause}`);
  });

  test(`${platform}: Branch mostra as etapas das fases reais; plano bloqueado falha com o motivo; sem aparelho no fim é erro claro`, async t => {
    const phases = [['PHASE_STAGE_SOURCE', 'Copiando'], ['PHASE_BUILD', 'Compilando'], ['PHASE_ARTIFACT', 'Coletando'], ['PHASE_DEVICE', 'Preparando o aparelho'], ['PHASE_INSTALL', 'Instalando'], ['PHASE_VALIDATE', 'Abrindo']];
    const { installer, events, config } = await setup(t, platform, { coordinator: { installBranch: async (intent, { onPhase, id }) => {
      for (const [code, message] of phases) { await onPhase({ code, message, severity: 'info' }); await new Promise(resolve => setImmediate(resolve)); }
      return { id, commitSha: 'b'.repeat(40), installed: { appId: 'br.com.exemplo.app', device: config.devices[0], at: 'agora', warning: 'INSTALL_OPENED_AND_CLOSED' } };
    } } });
    const created = await installer.create({ intent: branchIntent(platform) });
    await installer.settled(created.id);
    const [done] = await installer.list();
    assert.deepEqual(states(events, created.id).filter((state, index, all) => state !== all[index - 1]), ['QUEUED', 'PREPARING', 'BUILDING', 'INSTALLING', 'VALIDATING', 'DONE']);
    assert.equal(done.state, 'DONE');
    assert.equal(done.warning, 'INSTALL_OPENED_AND_CLOSED');
    assert.equal(done.source.commit, 'b'.repeat(7));
    assert.ok(done.log.some(entry => entry.state === 'BUILDING' && entry.message === 'Compilando'));
    const blocked = await setup(t, platform, { installer: { plan: async () => ({ status: 'BLOCKED', planDigest: null, items: [{ status: 'blocked', code: 'PORT_IN_USE' }] }) } });
    const failed = await blocked.installer.create({ intent: branchIntent(platform) });
    await blocked.installer.settled(failed.id);
    assert.equal((await blocked.installer.list())[0].error, 'PORT_IN_USE');
    const none = await setup(t, platform);
    const noDevice = await none.installer.create({ intent: branchIntent(platform) });
    await none.installer.settled(noDevice.id);
    assert.equal((await none.installer.list())[0].error, 'INSTALL_NO_DEVICE', 'o motorista sem instalação devolve erro de produto, não TypeError');
  });

  test(`${platform}: fases disparadas sem esperar mantêm a ordem; fase fora de ordem fica no log; falha de limpeza chega como aviso`, async t => {
    const { installer, events, config } = await setup(t, platform, { coordinator: { installBranch: async (intent, { onPhase, id }) => {
      for (const code of ['PHASE_BUILD', 'PHASE_DEVICE', 'PHASE_INSTALL', 'PHASE_VALIDATE', 'PHASE_BUILD']) onPhase({ code, message: code, severity: 'info' });
      return { id, commitSha: 'b'.repeat(40), installed: { appId: 'br.com.exemplo.app', device: config.devices[0], at: 'agora', warning: 'INSTALL_NOT_OPENED', cleanupFailed: true } };
    } } });
    const created = await installer.create({ intent: branchIntent(platform) });
    await installer.settled(created.id);
    const [done] = await installer.list();
    assert.deepEqual(states(events, created.id).filter((state, index, all) => state !== all[index - 1]), ['QUEUED', 'PREPARING', 'BUILDING', 'INSTALLING', 'VALIDATING', 'DONE']);
    assert.equal(done.state, 'DONE');
    assert.equal(done.warning, 'INSTALL_NOT_OPENED');
    assert.equal(done.cleanupFailed, true);
    assert.ok(done.log.some(entry => entry.severity === 'warn' && entry.code === 'INSTALL_TRANSITION_INVALID'));
  });

  test(`${platform}: cancelar ao abrir o app (depois de instalado) deixa instalado e não aberto, nunca cancelado`, async t => {
    const opening = gate();
    const { installer, config } = await setup(t, platform, { devices: { launchApp: async (_platform, _device, _appId, options) => {
      opening.open();
      await new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
    } } });
    const file = await installer.create({ path: config.file, device: config.devices[0].id });
    await opening.wait;
    assert.equal((await installer.list()).find(item => item.id === file.id).state, 'VALIDATING');
    const result = await installer.cancel(file.id);
    assert.equal(result.state, 'DONE');
    assert.equal(result.warning, 'INSTALL_OPEN_CANCELLED');
    assert.equal(result.installed.appId, 'br.com.exemplo.app');
  });

  test(`${platform}: a versão fica no registro da instalação: a do commit na Branch e a que o próprio pacote declara no arquivo`, async t => {
    const { installer, config } = await setup(t, platform, {
      coordinator: { installBranch: async () => ({ id: 'x', installed: { at: 'agora', appId: 'br.com.exemplo.app', device: { id: 'd', name: 'D' } }, commitSha: 'a'.repeat(40), appVersion: '1.4.2' }) },
      installer: { readPackage: async () => ({ ...platforms[platform].app, version: '3.1.0' }) },
    });
    const branch = await installer.create({ intent: branchIntent(platform) });
    await installer.settled(branch.id);
    assert.equal((await installer.list()).find(item => item.id === branch.id).source.version, '1.4.2');
    const file = await installer.create({ path: config.file, device: config.devices[0].id });
    assert.equal(file.source.version, '3.1.0');
    await installer.settled(file.id);
  });

  test(`${platform}: excluir apaga as instalações encerradas (concluída, com falha ou cancelada) e nunca a que está em andamento`, async t => {
    const hold = gate();
    let calls = 0, holding = false;
    const { installer, make, root, config } = await setup(t, platform, {
      coordinator: { installBranch: async () => { if (++calls === 1) throw new Error('falhou'); return { id: 'x', installed: undefined, commitSha: 'a'.repeat(40) }; } },
      devices: { installApp: async () => { if (holding) await hold.wait; } },
    });
    const failed = await installer.create({ intent: branchIntent(platform) });
    await installer.settled(failed.id);
    const done = await installer.create({ path: config.file, device: config.devices[0].id });
    await installer.settled(done.id);
    const cancelled = await installer.create({ intent: branchIntent(platform, { ref: 'outra' }) });
    await installer.cancel(cancelled.id);
    holding = true;
    const running = await installer.create({ path: config.file, device: config.devices[1].id });
    for (let n = 0; n < 200 && (await installer.list()).find(item => item.id === running.id).state !== 'INSTALLING'; n++) await new Promise(resolve => setTimeout(resolve, 5));
    const result = await installer.remove([failed.id, done.id, cancelled.id, running.id, 'inexistente']);
    assert.deepEqual(result.removed.sort(), [failed.id, done.id, cancelled.id].sort());
    assert.deepEqual(result.kept, [running.id]);
    assert.deepEqual((await installer.list()).map(item => item.id), [running.id]);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, 'installs.json'), 'utf8')).map(item => item.id), [running.id]);
    assert.deepEqual((await make().list()).map(item => item.id), [running.id]);
    hold.open();
    await installer.settled(running.id);
  });

  test(`${platform}: cancelar para o que ainda não chegou ao aparelho, limpa e não cancela mais depois`, async t => {
    const building = gate(), installing = gate();
    const { installer, config } = await setup(t, platform, {
      coordinator: { installBranch: async (intent, { signal, onPhase }) => { await onPhase({ code: 'PHASE_BUILD', message: 'Compilando', severity: 'info' }); building.open(); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))); } },
      devices: { installApp: async () => { installing.open(); await new Promise(resolve => setTimeout(resolve, 50)); } },
    });
    const queued = await installer.create({ intent: branchIntent(platform) });
    const waiting = await installer.create({ intent: branchIntent(platform, { ref: 'outra' }) });
    assert.equal((await installer.cancel(waiting.id)).state, 'CANCELLED');
    await building.wait;
    const cancelled = await installer.cancel(queued.id);
    assert.equal(cancelled.state, 'CANCELLED');
    assert.equal(cancelled.error, undefined);
    const file = await installer.create({ path: config.file, device: config.devices[1].id });
    await installing.wait;
    assert.equal((await installer.cancel(file.id)).state, 'INSTALLING', 'depois que a instalação começa ela termina');
    await installer.settled(file.id);
    assert.equal((await installer.list()).find(item => item.id === file.id).state, 'DONE');
    await assert.rejects(installer.cancel('inexistente'), { code: 'INSTALL_NOT_FOUND' });
  });
}

test('reinício: o que estava em andamento vira desconhecido, com o aviso, e o que terminou fica como estava', async t => {
  const hold = gate();
  const { installer, make, root, config } = await setup(t, 'android', { devices: { installApp: () => hold.wait } });
  const running = await installer.create({ path: config.file, device: config.devices[0].id });
  for (let n = 0; n < 100 && (await installer.list())[0].state !== 'INSTALLING'; n++) await new Promise(resolve => setTimeout(resolve, 5));
  const restarted = make();
  await restarted.recover();
  const [after] = await restarted.list();
  assert.equal(after.id, running.id);
  assert.equal(after.state, 'UNKNOWN');
  assert.equal(after.warning, 'INSTALL_UNKNOWN');
  assert.equal(after.log.at(-1).code, 'INSTALL_UNKNOWN');
  assert.equal(JSON.parse(await readFile(path.join(root, 'installs.json'), 'utf8'))[0].state, 'UNKNOWN');
  hold.open();
  await installer.settled(running.id);
});

test('histórico em paralelo não perde entradas e sobrevive a reabrir', async t => {
  const { installer, make, config } = await setup(t, 'android');
  const created = await Promise.all(Array.from({ length: 12 }, (_, index) => installer.create({ path: config.file, device: config.devices[index % 3 === 2 ? 1 : 0].id, androidUser: index })));
  await Promise.all(created.map(item => installer.settled(item.id)));
  const list = await make().list();
  assert.equal(list.length, 12);
  assert.deepEqual(new Set(list.map(item => item.id)), new Set(created.map(item => item.id)));
  assert.ok(list.every(item => item.state === 'DONE'));
});

test('histórico ilegível é guardado como corrompido antes de recomeçar vazio; o temporário não sobra se gravar falhar', async t => {
  const { installer, root, config } = await setup(t, 'android');
  await writeFile(path.join(root, 'installs.json'), '{ não é json');
  assert.deepEqual(await installer.list(), []);
  const kept = (await readdir(root)).filter(name => name.startsWith('installs.corrompido-'));
  assert.equal(kept.length, 1);
  assert.equal(await readFile(path.join(root, kept[0]), 'utf8'), '{ não é json');
  const created = await installer.create({ path: config.file, device: config.devices[0].id });
  await installer.settled(created.id);
  assert.equal(JSON.parse(await readFile(path.join(root, 'installs.json'), 'utf8')).length, 1);

  const blocked = await fixture(t);
  await mkdir(path.join(blocked, 'installs.json', 'dentro'), { recursive: true });
  const store = createInstallStore({ root: blocked, isActive: () => false });
  await assert.rejects(store.save({ id: 'a', createdAt: 'x', updatedAt: 'x' }));
  assert.deepEqual((await readdir(blocked)).filter(name => name.endsWith('.tmp')), []);
});

test('registro de histórico sem datas é descartado e não impede o Runner de abrir', async t => {
  const { installer, root } = await setup(t, 'android');
  await writeFile(path.join(root, 'installs.json'), JSON.stringify([{ id: 'antigo', at: '2026-12-07T18:48:24.571Z' }, { id: 'novo', createdAt: '2026-12-08T10:00:00.000Z', updatedAt: '2026-12-08T10:00:00.000Z', state: 'DONE' }]));
  assert.deepEqual((await installer.list()).map(item => item.id), ['novo']);
});

async function checked(t, overrides) { return setup(t, 'android', overrides); }

test('check lê o arquivo e diz o motivo antes de instalar', async t => {
  const { installer: ready, calls } = await checked(t);
  assert.deepEqual(await ready.check({ path: '/x/app.apk', device: 'emulator-5554' }), { platform: 'android', kind: 'apk', appId: 'br.com.exemplo.app', name: 'app.apk', device: { id: 'emulator-5554', name: 'Pixel' }, problem: null });
  const { installer: bad } = await checked(t, { installer: { readPackage: async () => ({ ...apk, abis: ['x86_64'] }) } });
  assert.equal((await bad.check({ path: '/x/app.apk', device: 'emulator-5554' })).problem, 'INSTALL_ARCH_INCOMPATIBLE');
  assert.equal(calls.length, 0);
});

test('check devolve o nome do app que a lista mostra: o do pacote, ou o do arquivo quando o pacote não diz', async t => {
  const { installer: named } = await setup(t, 'android', { installer: { readPackage: async () => ({ ...apk, name: "Joe's App" }) } });
  assert.equal((await named.check({ path: '/x/app-release.apk', device: 'emulator-5554' })).name, "Joe's App");
  const { installer: plain } = await setup(t, 'android');
  assert.equal((await plain.check({ path: '/x/app-release.apk', device: 'emulator-5554' })).name, 'app-release.apk');
});

test('match resolve o pedido uma vez, com o aparelho e a chave da fila, e não lista nada', async t => {
  const { installer, config } = await setup(t, 'android');
  assert.deepEqual(await installer.match({ path: config.file, device: config.devices[0].id }), { key: `android:${config.devices[0].id}`, kind: 'file', request: { path: config.file, device: config.devices[0].id } });
  assert.deepEqual(await installer.list(), []);
});

test('instalação por arquivo: o nome do registro é o de exibição do pacote, ou o nome do arquivo quando o pacote não diz', async t => {
  const named = await setup(t, 'android', { installer: { readPackage: async () => ({ ...apk, name: 'Meu App' }) } });
  const first = await named.installer.create({ path: '/x/app-release.apk', device: 'emulator-5554' });
  assert.equal(first.source.name, 'Meu App');
  await named.installer.settled(first.id);
  const plain = await setup(t, 'android');
  const second = await plain.installer.create({ path: '/x/app-release.apk', device: 'emulator-5554' });
  assert.equal(second.source.name, 'app-release.apk');
  await plain.installer.settled(second.id);
});

test('registro antigo sem versão continua sem versão: o arquivo no caminho pode ter mudado, e a versão lida dele seria falsa', async t => {
  const reads = [];
  const { root, installer, events } = await setup(t, 'android', { installer: { readPackage: async file => { reads.push(file); return { ...apk, version: '2.0.1' }; } } });
  const record = { id: 'a1', key: 'android:emulator-5554', kind: 'file', platform: 'android', device: { id: 'emulator-5554', name: 'Pixel' }, source: { kind: 'file', name: 'ainda-existe.apk', appId: apk.appId },
    request: { path: '/x/ainda-existe.apk', device: 'emulator-5554' }, state: 'DONE', log: [], createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:05:00.000Z' };
  await writeFile(path.join(root, 'installs.json'), JSON.stringify([record]));
  assert.equal((await installer.list())[0].source.version, undefined);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(reads, [], 'listar não lê o arquivo');
  assert.equal((await installer.list())[0].source.version, undefined);
  assert.deepEqual(events, [], 'e nada é anunciado');
  assert.equal(JSON.parse(await readFile(path.join(root, 'installs.json'), 'utf8'))[0].source.version, undefined);
});

test('instalação limpa: app de desenvolvimento com o mesmo id é desinstalado; loja e release só com a confirmação; outro ambiente fica', async () => {
  const { removeDebugInstall } = await import('../../../../src/contexts/devices/infrastructure/android/app/android-install.mjs');
  const run = (installed, dump) => { const calls = []; return { calls, exec: async (_adb, args) => { calls.push(args.slice(2).join(' ')); if (args.includes('path')) { if (!installed) throw new Error('none'); return 'package:/data/app/base.apk'; } if (args.includes('dumpsys')) return dump; return ''; } }; };
  const debug = 'Package [br.com.exemplo.app.dsv]\n  installerPackageName=null\n  pkgFlags=[ DEBUGGABLE HAS_CODE ALLOW_CLEAR_USER_DATA ]';
  const absent = run(false, '');
  assert.deepEqual(await removeDebugInstall('adb', 'R58M', 'br.com.exemplo.app.dsv', null, { exec: absent.exec }), { reinstalled: false });
  assert.deepEqual(absent.calls, ['shell pm path br.com.exemplo.app.dsv']);
  const dev = run(true, debug);
  assert.deepEqual(await removeDebugInstall('adb', 'R58M', 'br.com.exemplo.app.dsv', null, { exec: dev.exec }), { reinstalled: true });
  assert.ok(dev.calls.includes('uninstall br.com.exemplo.app.dsv'), 'só o id exato do app gerado');
  assert.ok(!dev.calls.some(call => /\bbr\.com\.exemplo\.app\b(?!\.dsv)/.test(call)), 'o app de outro ambiente não é tocado');
  const work = run(true, debug);
  assert.equal((await removeDebugInstall('adb', 'R58M', 'br.com.exemplo.app.dsv', { id: 10 }, { exec: work.exec })).reinstalled, true);
  assert.ok(work.calls.includes('shell pm uninstall --user 10 br.com.exemplo.app.dsv'));
  const store = debug.replace('installerPackageName=null', 'installerPackageName=com.android.vending');
  const release = 'installerPackageName=null\n  pkgFlags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]';
  for (const [dump, source] of [[store, 'store'], [release, 'release']]) {
    const asked = [];
    const refused = run(true, dump);
    assert.deepEqual(await removeDebugInstall('adb', 'R58M', 'br.com.exemplo.app.dsv', null, { exec: refused.exec, confirm: async request => { asked.push(request); return false; } }), { reinstalled: false, kept: source });
    assert.deepEqual(asked, [{ appId: 'br.com.exemplo.app.dsv', device: 'R58M', source }]);
    assert.ok(!refused.calls.some(call => /uninstall/.test(call)), 'sem confirmação, os dados reais da pessoa não são apagados');
    const silent = run(true, dump);
    assert.equal((await removeDebugInstall('adb', 'R58M', 'br.com.exemplo.app.dsv', null, { exec: silent.exec })).kept, source, 'sem quem confirme, também não apaga');
    const allowed = run(true, dump);
    assert.equal((await removeDebugInstall('adb', 'R58M', 'br.com.exemplo.app.dsv', null, { exec: allowed.exec, confirm: async () => true })).reinstalled, true);
    assert.ok(allowed.calls.includes('uninstall br.com.exemplo.app.dsv'));
  }
});

test('instalação que termina com o disco sem aceitar gravação avisa a tela do fim, em vez de parecer andando para sempre', async t => {
  let root;
  const context = await setup(t, 'android', { devices: { installApp: async () => { await rm(path.join(root, 'installs.json')); await mkdir(path.join(root, 'installs.json', 'dentro'), { recursive: true }); } } });
  root = context.root;
  const created = await context.installer.create({ path: context.config.file, device: context.config.devices[0].id });
  await context.installer.settled(created.id);
  const last = states(context.events, created.id).at(-1);
  assert.equal(last, (await context.installer.list()).find(item => item.id === created.id).state);
  assert.ok(['DONE', 'FAILED'].includes(last), last);
});
