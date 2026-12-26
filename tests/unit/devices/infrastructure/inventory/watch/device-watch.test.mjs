import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDeviceWatch } from '../../../../../../src/contexts/devices/infrastructure/inventory/watch/device-watch.mjs';
import { createTrackParser, watchAdb, watchPhones } from '../../../../../../src/contexts/devices/infrastructure/inventory/watch/adb-watch.mjs';
import { watchUsbmux } from '../../../../../../src/contexts/devices/infrastructure/inventory/watch/usbmux-watch.mjs';
import { encodeXml } from '../../../../../../src/shared/text/plain/plist.mjs';

const frame = text => `${text.length.toString(16).padStart(4, '0')}${text}`;
const fakeChild = () => { const child = new EventEmitter(); child.stdout = new EventEmitter(); child.killed = false; child.kill = () => { child.killed = true; child.emit('close'); }; return child; };
const wait = ms => new Promise(done => setTimeout(done, ms));

test('o fluxo do adb vem em pedaços: cada mensagem é a lista inteira, mesmo cortada no meio', () => {
  const lists = [];
  const parse = createTrackParser(list => lists.push(list));
  const message = frame('R58M123\tdevice\nXM1\tunauthorized\n');
  parse(Buffer.from(message.slice(0, 9)));
  assert.deepEqual(lists, []);
  parse(Buffer.from(message.slice(9) + frame('')));
  assert.deepEqual(lists, [[{ serial: 'R58M123', state: 'device' }, { serial: 'XM1', state: 'unauthorized' }], []]);
});

test('o adb é ouvido pelo socket do servidor (sem processo), reabre com espera crescente, volta ao início depois de uma lista e parar fecha o socket e cancela a reabertura', async () => {
  const sockets = []; const lists = []; const scheduled = []; const started = [];
  const fakeSocket = () => { const socket = new EventEmitter(); socket.written = []; socket.write = text => socket.written.push(text); socket.destroy = () => { socket.destroyed = true; socket.emit('close'); }; return socket; };
  const timers = { set: (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.at(-1); }, clear: timer => { timer.cleared = true; } };
  const watcher = watchAdb({ adb: async () => '/sdk/adb', onList: list => lists.push(list), timers,
    connect: options => { assert.deepEqual(options, { host: '127.0.0.1', port: 5037 }); const socket = fakeSocket(); sockets.push(socket); return socket; },
    spawnImpl: (file, args) => { started.push([file, args]); return new EventEmitter(); } });
  await wait(5);
  sockets[0].emit('connect');
  assert.deepEqual(sockets[0].written, ['0012host:track-devices']);
  const refused = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
  sockets[0].emit('error', refused); sockets[0].emit('close');
  assert.deepEqual(started, [['/sdk/adb', ['start-server']]]);
  scheduled[0].fn(); await wait(5);
  sockets[1].emit('close');
  assert.deepEqual(scheduled.map(item => item.ms), [1000, 2000]);
  scheduled[1].fn(); await wait(5);
  sockets[2].emit('data', Buffer.from('OKAY' + frame('A1\tdevice\n').slice(0, 5)));
  sockets[2].emit('data', Buffer.from(frame('A1\tdevice\n').slice(5)));
  assert.deepEqual(lists.at(-1), [{ serial: 'A1', state: 'device' }]);
  sockets[2].emit('close');
  assert.equal(scheduled[2].ms, 1000);
  watcher.stop();
  assert.equal(scheduled[2].cleared, true);
  scheduled[2].fn(); await wait(5);
  assert.equal(sockets.length, 3);
});

test('usbmuxd avisa cada iPhone que entra e sai, sem ninguém perguntar', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mux-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const socketPath = path.join(dir, 'usbmuxd');
  const packet = message => { const body = Buffer.from(encodeXml(message)); const head = Buffer.alloc(16); head.writeUInt32LE(16 + body.length, 0); return Buffer.concat([head, body]); };
  const clients = [];
  const server = net.createServer(socket => { clients.push(socket); socket.on('data', () => {}); });
  await new Promise(done => server.listen(socketPath, done));
  t.after(() => { for (const socket of clients) socket.destroy(); server.close(); });
  const seen = [];
  const watcher = watchUsbmux({ socketPath, onChange: devices => seen.push(devices.map(device => `${device.udid}/${device.connection}`)) });
  t.after(() => watcher.stop());
  await wait(50);
  clients[0].write(packet({ MessageType: 'Attached', DeviceID: 7, Properties: { SerialNumber: 'UDID-1', ConnectionType: 'USB' } }));
  await wait(50);
  clients[0].write(packet({ MessageType: 'Detached', DeviceID: 7 }));
  await wait(50);
  assert.deepEqual(seen.at(-3), []);
  assert.deepEqual(seen.at(-2), ['UDID-1/USB']);
  assert.deepEqual(seen.at(-1), []);
});

function harness(overrides = {}) {
  const events = { adbStarted: 0, adbStopped: 0, muxStarted: 0, muxStopped: 0, reads: 0, makers: [] };
  let sendList, sendMux;
  const watch = createDeviceWatch({ platform: 'darwin', adb: async () => '/sdk/adb', settleMs: 5, slowMs: 60_000,
    androidWatch: ({ onList }) => { events.adbStarted++; sendList = onList; return { stop: () => { events.adbStopped++; } }; },
    usbmuxWatch: ({ onChange }) => { events.muxStarted++; sendMux = onChange; return { stop: () => { events.muxStopped++; } }; },
    iphones: async () => { events.reads++; return [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled' }]; },
    identity: async serial => { events.makers.push(serial); return { manufacturer: 'Xiaomi', model: 'Redmi Note 12' }; }, ...overrides });
  return { watch, events, list: list => sendList(list), mux: devices => sendMux(devices) };
}

test('a vigia só roda com quem assiste: o primeiro assinante liga, o último desliga, e cada um recebe só mudança real', async () => {
  const { watch, events, list } = harness();
  assert.equal(watch.watching(), false);
  assert.equal(events.adbStarted + events.muxStarted, 0);
  const first = []; const second = [];
  const stopFirst = watch.subscribe(snapshot => first.push(snapshot));
  const stopSecond = watch.subscribe(snapshot => second.push(snapshot));
  assert.equal(events.adbStarted, 1);
  assert.equal(events.muxStarted, 1);
  await wait(10);
  list([{ serial: 'A1', state: 'device' }, { serial: 'emulator-5554', state: 'device' }]);
  await wait(10);
  list([{ serial: 'A1', state: 'device' }, { serial: 'emulator-5554', state: 'device' }]);
  assert.deepEqual(first.at(-1).android, [{ serial: 'A1', state: 'device', manufacturer: 'Xiaomi', model: 'Redmi Note 12' }]);
  assert.deepEqual(events.makers, ['A1']);
  const received = first.length;
  assert.ok(second.length >= 1);
  stopFirst();
  assert.equal(events.adbStopped, 0);
  stopSecond();
  assert.deepEqual([events.adbStopped, events.muxStopped, watch.watching()], [1, 1, false]);
  assert.equal(first.length, received);
  assert.equal(watch.snapshot().android, null);
});

test('ligar ou desligar um emulador ou um Simulador também chega a quem assiste, sem ninguém perguntar e sem mudar o que os agentes veem', async () => {
  let booted = [];
  const { watch, mux, list } = harness({ simulators: async () => booted });
  const heard = [];
  const stop = watch.subscribe(snapshot => heard.push(snapshot));
  await wait(20);
  list([{ serial: 'A1', state: 'device' }]);
  await wait(10);
  const base = heard.length;
  list([{ serial: 'A1', state: 'device' }, { serial: 'emulator-5554', state: 'device' }]);
  assert.equal(heard.length, base + 1, 'o emulador que liga é um aviso');
  assert.deepEqual(heard.at(-1).android, heard[base - 1].android, 'o que os agentes veem não muda');
  list([{ serial: 'A1', state: 'device' }, { serial: 'emulator-5554', state: 'device' }]);
  assert.equal(heard.length, base + 1, 'a mesma lista não é aviso');
  booted = ['SIM-1'];
  mux([]);
  await wait(30);
  assert.equal(heard.length, base + 2, 'o Simulador que liga é um aviso');
  list([{ serial: 'A1', state: 'device' }]);
  assert.equal(heard.length, base + 3, 'o emulador que desliga é um aviso');
  stop();
});

test('um iPhone que entra ou sai pelo cabo refaz a leitura uma vez só; sem eventos não há leitura nova', async () => {
  const { watch, events, mux } = harness();
  const stop = watch.subscribe(() => {});
  await wait(10);
  assert.equal(events.reads, 1);
  mux([{ id: 1, udid: 'U1', connection: 'USB' }]); mux([{ id: 1, udid: 'U1', connection: 'USB' }, { id: 2, udid: 'U2', connection: 'USB' }]);
  await wait(30);
  assert.equal(events.reads, 2);
  await wait(60);
  assert.equal(events.reads, 2);
  assert.equal(watch.stats().adbStreams, 1);
  stop();
  mux([]);
  await wait(30);
  assert.equal(events.reads, 2);
});

test('fora do Mac não há leitura de iPhone nem vigia do usbmux', async () => {
  const { watch, events } = harness({ platform: 'linux' });
  const stop = watch.subscribe(() => {});
  await wait(10);
  assert.deepEqual([events.adbStarted, events.muxStarted, events.reads], [1, 0, 0]);
  stop();
});

test('um resultado que chega depois de parar é descartado, e ligar de novo começa do zero com a leitura própria', async () => {
  let release; let calls = 0;
  const { watch, events } = harness({ iphones: () => { calls++; return new Promise(resolve => { release = () => resolve([{ id: `C${calls}`, udid: `U${calls}`, name: `iPhone ${calls}`, developerMode: 'enabled' }]); }); } });
  const heard = [];
  const stop = watch.subscribe(view => heard.push(view));
  await wait(5);
  stop();
  release();
  await wait(10);
  assert.equal(watch.snapshot().ios, null);
  assert.equal(heard.length, 0);
  const again = [];
  const stopAgain = watch.subscribe(view => again.push(view));
  await wait(5);
  assert.equal(calls, 2);
  release();
  await wait(10);
  assert.equal(again.at(-1).ios[0].udid, 'U2');
  stopAgain();
  assert.equal(events.adbStopped, 2);
});

test('leitura que falha não vira rejeição solta e deixa os aparelhos como estavam', async () => {
  const failures = [];
  process.on('unhandledRejection', failure => failures.push(failure));
  let fail = false;
  const { watch } = harness({ iphones: async () => { if (fail) throw new Error('devicectl falhou'); return [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled' }]; }, identity: async () => { throw new Error('adb falhou'); } });
  const stop = watch.subscribe(() => {});
  await wait(10);
  fail = true;
  await watch.refresh();
  await wait(10);
  assert.equal(watch.snapshot().ios[0].udid, 'U1');
  stop();
  assert.deepEqual(failures, []);
});

test('quem pergunta enquanto uma leitura roda espera por ela, em vez de abrir outro devicectl', async () => {
  let calls = 0; let release;
  const { watch } = harness({ iphones: () => { calls++; return new Promise(resolve => { release = () => resolve([]); }); } });
  const stop = watch.subscribe(() => {});
  const waited = watch.refresh();
  assert.equal(calls, 1);
  release();
  await waited;
  stop();
});

test('o nome do Android que falha ou volta vazio é perguntado de novo depois de uma espera que cresce, sem laço, e o que chegou fica guardado', async () => {
  const answers = [null, null, { manufacturer: 'Google', model: 'Pixel 8' }];
  const asked = [];
  const { watch, list } = harness({ identityRetryMs: 20, identity: async () => { asked.push(Date.now()); return answers[Math.min(asked.length - 1, answers.length - 1)]; } });
  const seen = [];
  const stop = watch.subscribe(snapshot => seen.push(snapshot));
  await wait(10);
  list([{ serial: 'A1', state: 'device' }]);
  await wait(15);
  assert.equal(asked.length, 1, 'uma pergunta por vez, sem laço');
  await wait(60);
  assert.equal(asked.length, 3, 'tentou de novo com espera de 20 ms e depois de 40 ms');
  assert.ok(asked[2] - asked[1] >= 35, 'a segunda espera dobrou');
  assert.equal(seen.at(-1).android[0].model, 'Pixel 8');
  await wait(100);
  assert.equal(asked.length, 3, 'com o nome na mão não pergunta mais');
  stop();
});

test('ao parar a vigia, a nova pergunta do nome do Android não acontece', async () => {
  const asked = [];
  const { watch, list } = harness({ identityRetryMs: 20, identity: async () => { asked.push(1); return null; } });
  const stop = watch.subscribe(() => {});
  await wait(10);
  list([{ serial: 'A1', state: 'device' }]);
  await wait(10);
  stop();
  await wait(80);
  assert.equal(asked.length, 1);
});

test('a leitura lenta espera cada vez mais enquanto nada muda e volta ao ritmo base quando algo muda', async () => {
  let phones = [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled' }];
  const { watch, events } = harness({ slowMs: 40, iphones: async () => { events.reads++; return phones; } });
  const stop = watch.subscribe(() => {});
  await wait(10);
  assert.equal(events.reads, 1);
  // Sem mudança: leituras em ~40, ~120 (+80, o teto de 2x), ~200: em 300 ms são ~4 além da primeira, não 7 como num intervalo fixo.
  await wait(300);
  assert.ok(events.reads >= 3 && events.reads <= 6, `leituras: ${events.reads}`);
  const before = events.reads;
  phones = [];
  await wait(400);
  assert.ok(events.reads > before);
  stop();
});

test('parar e ligar de novo durante uma leitura lenta não deixa duas correntes de leitura', async () => {
  let release; let reads = 0;
  const { watch } = harness({ slowMs: 50, iphones: () => { reads++; return reads === 2 ? new Promise(resolve => { release = () => resolve([]); }) : Promise.resolve([]); } });
  let stop = watch.subscribe(() => {});
  await wait(90);
  assert.equal(reads, 2, 'a leitura lenta está em andamento');
  stop(); stop = watch.subscribe(() => {});
  const before = reads;
  release();
  await wait(400);
  const perChain = (reads - before);
  // Uma corrente só (a da nova geração): leituras em ~50, ~150 e ~250 ms (+ a imediata do novo início); duas correntes dariam o dobro.
  assert.ok(perChain <= 6, `leituras: ${perChain}`);
  stop();
});

test('a tela de uma plataforma só observa essa plataforma: Android não lê iOS e iOS não abre o adb', async () => {
  const spawned = [];
  const watch = createDeviceWatch({ platform: 'darwin', adb: async () => '/sdk/adb', settleMs: 5, slowMs: 60_000,
    iphones: async () => { spawned.push('devicectl'); return []; }, simulators: async () => { spawned.push('simctl'); return []; }, identity: async () => null,
    androidWatch: () => { spawned.push('adb'); return { stop() {} }; }, usbmuxWatch: () => { spawned.push('usbmux'); return { stop() {} }; } });
  const stopAndroid = watch.subscribe(() => {}, ['android']);
  await wait(20);
  assert.deepEqual(spawned, ['adb']);
  await watch.refresh();
  assert.deepEqual(spawned, ['adb']);
  stopAndroid();
  spawned.length = 0;
  const stopIos = watch.subscribe(() => {}, ['ios']);
  await wait(20);
  assert.deepEqual(spawned.sort(), ['devicectl', 'simctl', 'usbmux']);
  stopIos();
  assert.equal(watch.watching(), false);
  spawned.length = 0;
  await watch.refresh();
  assert.deepEqual(spawned, []);
});

test('com uma tela aberta, o Android do Wi-Fi é procurado de tempo em tempo; sem ninguém olhando, para', async () => {
  let looks = 0;
  const watch = createDeviceWatch({ platform: 'linux', adb: async () => '/sdk/adb', iphones: async () => [], identity: async () => null, androidWatch: () => ({ stop() {} }), wireless: async () => { looks++; }, wirelessMs: 5 });
  const stop = watch.subscribe(() => {}, ['android']);
  await wait(60);
  assert.ok(looks >= 2);
  stop();
  const before = looks;
  await wait(30);
  assert.ok(looks <= before + 1);
});

test('o mesmo Android no cabo e no Wi-Fi chega uma vez só, e a resposta que atrasa ou vem depois de parar não vale', async () => {
  const lists = []; const answers = []; let push;
  const watcher = watchPhones({ adb: async () => '/sdk/adb', onList: list => lists.push(list), watch: ({ onList }) => { push = onList; return { stop() {} }; }, phones: () => new Promise(resolve => answers.push(resolve)) });
  const raw = [{ serial: 'R58A', state: 'device' }, { serial: '10.0.0.7:41000', state: 'device' }];
  void push(raw); void push(raw); await wait(5);
  answers[1]([{ id: 'R58A', state: 'device' }]); answers[0]([]); await wait(5);
  assert.deepEqual(lists, [[{ serial: 'R58A', state: 'device' }]]);
  void push(raw); await wait(5); watcher.stop(); answers[2]([]); await wait(5);
  assert.equal(lists.length, 1);
});

test('procurar o adb falhou: o vigia tenta de novo em vez de parar', async () => {
  const scheduled = [], lists = [];
  const watcher = watchAdb({ adb: async () => { throw new Error('sem permissão'); }, onList: list => lists.push(list), timers: { set: (fn, ms) => scheduled.push({ fn, ms }), clear: () => {} } });
  await new Promise(resolve => setTimeout(resolve, 5));
  watcher.stop();
  assert.equal(scheduled.length, 1);
  assert.deepEqual(lists, [[]]);
});
