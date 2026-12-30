import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { granted } from '../../../../../support/core/approval.mjs';
import { createDeviceControl } from '../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { DEVICE_OPS, allOpKeys, validateParams } from '../../../../../../src/contexts/devices/domain/control/environment/device-ops.mjs';
import { createAndroidOps, quoted } from '../../../../../../src/contexts/devices/infrastructure/android/control/operations/ops-android.mjs';
import { createWebOps } from '../../../../../../src/contexts/devices/infrastructure/web/operations/ops-web.mjs';
import { controlValidators } from '../../../../../../electron/ipc/validation/ipc-schemas.mjs';
import { handleMessage, tools } from '../../../../../../src/mcp.mjs';
import { createLogStore } from '../../../../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const APP = 'br.com.exemplo.loja';
/** An adb that records the argument lists it was given and answers like the device does; `answer(args)` can return text or throw. */
const recorder = (answer = () => '') => { const calls = []; return { calls, adb: async (args, timeout) => { calls.push(args); return answer(args, timeout); } }; };
const android = (options = {}, answer) => { const fake = recorder(answer); return { ...fake, ops: createAndroidOps({ adb: fake.adb, emulator: true, appId: () => APP, wait: async () => {}, ...options }) }; };
const deviceControl = (ops, extra = {}) => createDeviceControl({ operations: ops, platform: 'android', ...extra });

test('os parâmetros são validados por kind+op: faltando, sobrando, tipo e faixa', () => {
  assert.deepEqual(validateParams('location', 'set', { latitude: -23.5, longitude: -46.6 }), { latitude: -23.5, longitude: -46.6 });
  for (const [kind, op, params] of [['location', 'set', { latitude: 91, longitude: 0 }], ['location', 'set', { latitude: 1 }], ['location', 'set', { latitude: 1, longitude: 1, extra: 1 }],
    ['permissions', 'grant', { permission: 'a; ls' }], ['network', 'offline', { enabled: 'sim' }], ['network', 'throttle', { profile: 'rapido' }], ['environment', 'font_scale', { scale: 9 }],
    ['app', 'install', { path: 'relativo.apk' }], ['app', 'launch', { app: 'sem ponto' }], ['nada', 'x', {}], ['location', 'nada', {}], ['location', 'set', []]]) {
    assert.throws(() => validateParams(kind, op, params), { code: 'ARGUMENT_INVALID' }, `${kind}.${op} ${JSON.stringify(params)}`);
  }
  assert.equal(allOpKeys().length, Object.values(DEVICE_OPS).reduce((sum, ops) => sum + Object.keys(ops).length, 0));
});

test('Android: o arquivo vai para Downloads e entra no índice da galeria; com campo de anexo na tela, vai direto para ele', async t => {
  const place = await fixture(t), file = path.join(place, "nota d'água.png");
  await writeFile(file, 'png');
  const { ops, calls } = android();
  assert.deepEqual(await ops['system.add_file'].run({ path: file }), { name: 'mobile-runner-nota-d-agua.png', place: 'Downloads e galeria' });
  assert.deepEqual(calls[0].slice(0, 1).concat(calls[0].at(-1)), ['push', '/sdcard/Download/mobile-runner-nota-d-agua.png']);
  assert.ok(calls[1].includes('scan_file'));
  await ops['system.remove_files'].run({});
  assert.deepEqual(calls.at(-1), ['shell', 'rm', '-f', '/sdcard/Download/mobile-runner-*']);
  const field = android({ attach: async () => ({ place: 'campo' }) });
  assert.deepEqual(await field.ops['system.add_file'].run({ path: file }), { place: 'campo' });
  assert.deepEqual(field.calls, []);
  await assert.rejects(ops['system.add_file'].run({ path: path.join(place, 'nada.pdf') }), { code: 'ARGUMENT_INVALID' });
});

test('Android: limpar os dados só termina depois que o sistema encerrou o app antigo, para o reaberto não ser fechado junto', async () => {
  const told = [], { ops } = android({ wait: async ms => { told.push(ms); } }, args => { told.push(args[1]); return 'Success'; });
  await ops['app.clear_data'].run({ app: APP });
  assert.equal(told[0], 'pm');
  assert.ok(told[1] > 1000, 'o Android encerra a tarefa antiga 1 s depois da limpeza');
});

test('Android: argv exato de cada comando, sem shell do computador e com o texto do agente entre aspas para o shell do aparelho', async () => {
  const { ops, calls } = android();
  const run = (key, params) => ops[key].run(params);
  await run('app.launch', { app: APP });
  await run('app.terminate', { app: APP });
  await run('app.install', { path: '/tmp/app.apk' });
  await run('app.uninstall', { app: APP });
  await run('app.clear_data', { app: APP });
  await run('app.open_url', { url: 'https://exemplo.com/a?b=1&c=2' });
  await run('location.set', { latitude: -23.55, longitude: -46.63 });
  await run('permissions.grant', { app: APP, permission: 'android.permission.CAMERA' });
  await run('permissions.revoke', { app: APP, permission: 'android.permission.CAMERA' });
  await run('network.offline', { enabled: true });
  await run('network.wifi', { enabled: false });
  await run('network.data', { enabled: true });
  await run('network.throttle', { profile: 'edge', latencyMs: 300 });
  await run('network.throttle', { downloadKbps: 400, uploadKbps: 100 });
  await run('network.reset', {});
  await run('environment.font_scale', { scale: 1.3 });
  await run('environment.display', { width: 720, height: 1280, density: 240 });
  await run('environment.display_reset', {});
  await run('system.notification', { title: "Ana's", text: 'olá; mundo' });
  await run('system.biometric', { action: 'touch' });
  await run('system.biometric', { action: 'remove' });
  assert.deepEqual(calls, [
    ['shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1'],
    ['shell', 'am', 'force-stop', APP],
    ['install', '-r', '-t', '/tmp/app.apk'],
    ['shell', 'pm', 'uninstall', APP],
    ['shell', 'pm', 'clear', APP],
    ['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', "'https://exemplo.com/a?b=1&c=2'"],
    ['emu', 'geo', 'fix', '-46.63', '-23.55'],
    ['shell', 'pm', 'grant', APP, 'android.permission.CAMERA'],
    ['shell', 'pm', 'revoke', APP, 'android.permission.CAMERA'],
    ['shell', 'cmd', 'connectivity', 'airplane-mode', 'enable'],
    ['shell', 'cmd', 'wifi', 'set-wifi-enabled', 'disabled'],
    ['shell', 'cmd', 'phone', 'data', 'enable'],
    ['emu', 'network', 'speed', 'edge'], ['emu', 'network', 'delay', '300'],
    ['emu', 'network', 'speed', '100:400'],
    ['emu', 'network', 'speed', 'full'], ['emu', 'network', 'delay', 'none'],
    ['shell', 'settings', 'put', 'system', 'font_scale', '1.3'],
    ['shell', 'wm', 'size', '720x1280'], ['shell', 'wm', 'density', '240'],
    ['shell', 'wm', 'size', 'reset'], ['shell', 'wm', 'density', 'reset'],
    ['shell', 'cmd', 'notification', 'post', '-t', "'Ana'\\''s'", 'mobile-runner', "'olá; mundo'"],
    ['emu', 'finger', 'touch', '1'],
    ['emu', 'finger', 'remove'],
  ]);
  assert.equal(quoted("a'b"), "'a'\\''b'");
});

test('aparelho de verdade: o que só existe no emulador diz isso; o resto continua valendo', async () => {
  const { ops, calls } = android({ emulator: false });
  for (const key of ['location.set', 'network.throttle', 'network.reset', 'system.biometric']) assert.match(ops[key].unsupported, /emulador/, key);
  assert.equal(ops['network.throttle'].run, undefined);
  assert.match(ops['location.clear'].unsupported, /location\.set/);
  assert.match(ops['permissions.reset'].unsupported, /permissions\.revoke/);
  await ops['permissions.grant'].run({ app: APP, permission: 'android.permission.CAMERA' });
  assert.equal(calls.length, 1);
});

test('comando que o Android não tem vira "não suportado"; recusa do aparelho vira falha com o motivo; sem app conhecido pede o app', async () => {
  const missing = android({}, () => "cmd: Can't find service: connectivity\n");
  await assert.rejects(missing.ops['network.offline'].run({ enabled: true }), { code: 'OPERATION_UNSUPPORTED' });
  const unknown = android({}, () => 'Unknown command: wm\n');
  await assert.rejects(unknown.ops['environment.display'].run({ width: 720, height: 1280, density: 240 }), { code: 'OPERATION_UNSUPPORTED' });
  const denied = android({}, () => "Exception occurred while executing 'grant':\njava.lang.SecurityException: Package br.com.exemplo.loja has not requested permission\n");
  await assert.rejects(denied.ops['permissions.grant'].run({ app: APP, permission: 'android.permission.CAMERA' }), error => error.code === 'DEVICE_OPERATION_FAILED' && /Exception occurred/.test(error.details.reason));
  const thrown = android({}, () => { throw Object.assign(new Error('Command failed'), { stdout: 'Failure [DELETE_FAILED_INTERNAL_ERROR]\n', stderr: '' }); });
  await assert.rejects(thrown.ops['app.uninstall'].run({ app: APP }), error => error.code === 'DEVICE_OPERATION_FAILED' && /DELETE_FAILED/.test(error.details.reason));
  const koEmu = android({}, () => 'KO: bad coordinates\n');
  await assert.rejects(koEmu.ops['location.set'].run({ latitude: 1, longitude: 1 }), { code: 'DEVICE_OPERATION_FAILED' });
  const bare = android({ appId: undefined });
  await assert.rejects(bare.ops['app.state'].run({}), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(android().ops['network.throttle'].run({}), { code: 'ARGUMENT_INVALID' });
});

test('estado e lista do app saem da resposta do aparelho', async () => {
  const running = android({}, args => args.includes('pidof') ? '4242\n' : '');
  assert.deepEqual(await running.ops['app.state'].run({ app: APP }), { app: APP, running: true });
  const stopped = android({}, args => { if (args.includes('pidof')) throw Object.assign(new Error('exit 1'), { code: 1, stdout: '', stderr: '' }); return ''; });
  assert.deepEqual(await stopped.ops['app.state'].run({ app: APP }), { app: APP, running: false });
  const listing = android({}, () => 'package:br.com.b\r\npackage:br.com.a\r\n');
  assert.deepEqual(await listing.ops['app.list'].run({}), { apps: ['br.com.a', 'br.com.b'] });
});

test('abrir o app de novo é fechar e abrir, na ordem, em qualquer plataforma; onde não fecha, diz por quê', async () => {
  const { ops, calls } = android();
  const events = [];
  const control = deviceControl(ops, { log: async event => { events.push(event); } });
  const done = await control.operate('app', 'relaunch', { params: {} });
  assert.equal(done.resumo, 'Abriu o app de novo');
  const index = verb => calls.findIndex(call => call.includes(verb === 'terminate' ? 'force-stop' : 'monkey') || call.includes(verb));
  assert.ok(index('terminate') >= 0 && index('terminate') < index('launch'), JSON.stringify(calls));
  assert.equal(control.capabilities().operations['app.relaunch'].via, ops.via);
  const web = deviceControl({ via: 'web', 'app.launch': { unsupported: 'só no navegador' }, 'app.terminate': { unsupported: 'só no navegador' } });
  assert.equal(web.capabilities().operations['app.relaunch'].via, null);
  await assert.rejects(web.operate('app', 'relaunch', { params: {} }), { code: 'OPERATION_UNSUPPORTED' });
});

test('o controle aplica a operação: valida, usa o app da sessão, destrutiva exige a aprovação do app certo e deixa a linha de atividade', async () => {
  const { ops, calls } = android();
  const events = [];
  const control = deviceControl(ops, { log: async event => { events.push(event); } });
  const done = await control.operate('permissions', 'grant', { params: { permission: 'android.permission.CAMERA' } });
  assert.deepEqual(calls.at(-1), ['shell', 'pm', 'grant', APP, 'android.permission.CAMERA']);
  assert.equal(done.ok, true);
  assert.equal(done.resumo, 'Concedeu uma permissão');
  assert.deepEqual([events[0].channel, events[0].detail.verb, events[0].detail.op, events[0].detail.ok], ['activity', 'operate', 'permissions.grant', true]);
  assert.doesNotMatch(JSON.stringify(events[0]), /CAMERA/, 'o evento não leva os parâmetros');

  await assert.rejects(control.operate('app', 'clear_data', { params: {} }), { code: 'CONFIRMATION_REQUIRED' });
  await assert.rejects(control.operate('app', 'uninstall', { params: {}, confirm: 'inventado' }), { code: 'CONFIRMATION_REQUIRED' });
  const uninstall = extra => control.operate('app', 'uninstall', { params: {}, ...extra });
  const token = await granted(control, uninstall);
  await assert.rejects(control.operate('app', 'uninstall', { params: { app: 'br.com.outra' }, confirm: token }), { code: 'CONFIRMATION_REQUIRED' });
  const before = calls.length;
  await uninstall({ confirm: token });
  assert.deepEqual(calls.slice(before), [['shell', 'pm', 'uninstall', APP]]);
  await assert.rejects(uninstall({ confirm: token }), { code: 'CONFIRMATION_REQUIRED' });
  const other = await granted(control, uninstall);
  await assert.rejects(control.operate('app', 'clear_data', { params: {}, confirm: other }), { code: 'CONFIRMATION_REQUIRED' });

  await assert.rejects(control.operate('location', 'set', { params: { latitude: 200, longitude: 0 } }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(control.operate('nada', 'x', {}), { code: 'ARGUMENT_INVALID' });
  const noApp = deviceControl(android({ appId: undefined }).ops);
  await assert.rejects(noApp.operate('app', 'clear_data', { params: {} }), { code: 'ARGUMENT_INVALID' });
});

test('falha do aparelho deixa atividade com ok falso e sobe o erro; sem operações a sessão diz que não suporta', async () => {
  const events = [];
  const { ops } = android({}, () => 'Error: boom\n');
  const control = deviceControl(ops, { log: async event => { events.push(event); } });
  await assert.rejects(control.operate('environment', 'font_scale', { params: { scale: 1.3 } }), { code: 'DEVICE_OPERATION_FAILED' });
  assert.equal(events[0].detail.ok, false);
  const bare = createDeviceControl({ platform: 'ios' });
  await assert.rejects(bare.operate('environment', 'font_scale', { params: { scale: 1.3 } }), { code: 'OPERATION_UNSUPPORTED' });
  assert.deepEqual(bare.capabilities().operations['location.set'], { via: null, reason: 'Nenhuma das fontes desta sessão implementa esta operação.' });
});

test('capacidades por tipo de aparelho: emulador, aparelho de verdade e web, com motivo do que cai e do que é limitado', () => {
  const ask = ops => deviceControl(ops).capabilities().operations;
  const emulator = ask(android().ops);
  assert.deepEqual(emulator['location.set'], { via: 'android' });
  assert.equal(emulator['network.throttle'].degraded, true);
  assert.match(emulator['network.throttle'].reason, /Wi-Fi/);
  assert.equal(emulator['network.offline'].degraded, true);
  const physical = ask(android({ emulator: false }).ops);
  assert.equal(physical['location.set'].via, null);
  assert.match(physical['location.set'].reason, /emulador/);
  assert.equal(physical['permissions.grant'].via, 'android');
  const web = ask(createWebOps({ command: async () => ({}) }));
  assert.equal(web['location.set'].via, 'web');
  assert.equal(web['network.wifi'].via, null);
  assert.match(web['app.uninstall'].reason, /navegador é o app/);
  assert.equal(Object.keys(web).length, allOpKeys().length);
  assert.deepEqual(Object.keys(physical).sort(), Object.keys(emulator).sort());
});

test('web: cada operação vira o método do protocolo certo, com as unidades certas; o que o navegador não tem diz o motivo', async () => {
  const sent = [];
  const command = async (method, params) => { sent.push([method, params]); return method === 'Runtime.evaluate' ? { result: { value: 'https://exemplo.com' } } : {}; };
  const ops = createWebOps({ command });
  await ops['location.set'].run({ latitude: -23.5, longitude: -46.6 });
  await ops['location.clear'].run({});
  await ops['permissions.grant'].run({ permission: 'camera' });
  await ops['permissions.revoke'].run({ permission: 'geolocation' });
  await ops['permissions.reset'].run({});
  await ops['network.offline'].run({ enabled: true });
  await ops['network.throttle'].run({ downloadKbps: 800, latencyMs: 150 });
  await ops['network.reset'].run({});
  await ops['environment.display'].run({ width: 400, height: 800 });
  await ops['environment.display_reset'].run({});
  await ops['app.open_url'].run({ url: 'https://exemplo.com/x' });
  assert.deepEqual(sent.filter(([method]) => method !== 'Runtime.evaluate'), [
    ['Emulation.setGeolocationOverride', { latitude: -23.5, longitude: -46.6, accuracy: 10 }],
    ['Emulation.clearGeolocationOverride', undefined],
    ['Browser.grantPermissions', { permissions: ['videoCapture'], origin: 'https://exemplo.com' }],
    ['Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'denied', origin: 'https://exemplo.com' }],
    ['Browser.resetPermissions', undefined],
    ['Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }],
    ['Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 100000, uploadThroughput: -1 }],
    ['Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }],
    ['Runner.showPageAt', { width: 400, height: 800, deviceScaleFactor: 0, mobile: false, touch: false, scale: 1 }],
    ['Runner.showPageAt', undefined],
    ['Page.navigate', { url: 'https://exemplo.com/x' }],
  ]);
  await assert.rejects(ops['permissions.grant'].run({ permission: 'usb' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(ops['environment.display'].run({ width: 1, height: 1, density: 200 }), { code: 'OPERATION_UNSUPPORTED' });
  await assert.rejects(ops['app.open_url'].run({ url: 'file:///etc/passwd' }), { code: 'ARGUMENT_INVALID' });
});

test('o esquema do núcleo, as ferramentas MCP e o catálogo aceitam e recusam o mesmo', async () => {
  assert.equal(controlValidators['device.operate']({ sessionId: SESSION, kind: 'network', op: 'offline', params: { enabled: true } }), true);
  assert.equal(controlValidators['device.operate']({ sessionId: SESSION, kind: 'app', op: 'uninstall', confirm: 'abc' }), true);
  assert.equal(controlValidators['device.operate']({ sessionId: SESSION, kind: 'shell', op: 'x' }), false);
  assert.equal(controlValidators['device.operate']({ sessionId: SESSION, kind: 'network', op: 'off; ls' }), false);
  const environment = tools.find(tool => tool.name === 'device_environment').inputSchema;
  assert.equal(environment.oneOf.length - 1, allOpKeys().filter(key => !key.startsWith('app.')).length);
  const throttle = environment.oneOf.find(entry => entry.properties?.kind.const === 'network' && entry.properties.op.const === 'throttle');
  assert.deepEqual(Object.keys(throttle.properties.params.properties), ['profile', 'downloadKbps', 'uploadKbps', 'latencyMs']);
  assert.deepEqual(tools.find(tool => tool.name === 'device_app').inputSchema.properties.op.enum, Object.keys(DEVICE_OPS.app));

  const seen = [];
  const rpc = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  const reply = await handleMessage(rpc(1, 'device_environment', { session: SESSION, kind: 'location', op: 'set', params: { latitude: 1, longitude: 2 } }),
    async (channel, payload) => { seen.push({ channel, payload }); return { ok: true, resumo: 'Mudou a localização', limite: 'só no emulador' }; }, '');
  assert.deepEqual(seen[0], { channel: 'device.operate', payload: { sessionId: SESSION, kind: 'location', op: 'set', params: { latitude: 1, longitude: 2 } } });
  assert.equal(reply.result.content[0].text, 'Mudou a localização. Limite: só no emulador');
  const app = await handleMessage(rpc(2, 'device_app', { session: SESSION, op: 'clear_data', app: APP, confirm: 'tok' }),
    async (channel, payload) => { seen.push({ channel, payload }); return { ok: true, resumo: 'Limpou os dados do app' }; }, '');
  assert.deepEqual(seen[1].payload, { sessionId: SESSION, kind: 'app', op: 'clear_data', params: { app: APP }, confirm: 'tok' });
  assert.equal(app.result.content[0].text, 'Limpou os dados do app.');
  const refused = await handleMessage(rpc(3, 'device_app', { session: SESSION, op: 'uninstall' }), async () => { throw Object.assign(new Error(), { code: 'CONFIRMATION_REQUIRED' }); }, '');
  assert.match(refused.result.content[0].text, /^CONFIRMATION_REQUIRED: Esta ação precisa da aprovação da pessoa/);
});

test('a linha de atividade da operação cabe no esquema do log da sessão', async t => {
  const root = await fixture(t);
  const store = createLogStore({ sessionRoot: root, sessionId: SESSION });
  const control = createDeviceControl({ operations: android().ops, platform: 'android', log: event => store.append(event) });
  await control.operate('environment', 'font_scale', { params: { scale: 1.3 } });
  const [line] = await store.query({ channel: 'activity' });
  assert.deepEqual([line.message, line.detail.verb, line.detail.op], ['Mudou o tamanho da fonte', 'operate', 'environment.font_scale']);
  await store.close();
});

test('no navegador a rede lenta aceita os perfis nomeados do emulador, com as mesmas velocidades', async () => {
  const sent = [];
  const ops = createWebOps({ command: async (method, params) => { sent.push([method, params]); return {}; } });
  await ops['network.throttle'].run({ profile: 'umts' });
  await ops['network.throttle'].run({ profile: 'full' });
  assert.deepEqual(sent[0], ['Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 240000, uploadThroughput: 48000 }]);
  assert.deepEqual(sent[1], ['Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }]);
});
