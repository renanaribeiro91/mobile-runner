import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { androidLine, appleLine, startNativeLog } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/log/native-log.mjs';
import { observedLog } from '../../../../../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs';

test('linha do logcat (-v epoch) vira hora, nível e texto', () => {
  assert.deepEqual(androidLine('1733306401.123  4321  4321 E AndroidRuntime: FATAL EXCEPTION: main'), { ts: '2024-12-04T10:00:01.123Z', level: 'error', text: 'AndroidRuntime: FATAL EXCEPTION: main' });
  assert.deepEqual(androidLine('texto solto'), { level: 'info', text: 'texto solto' });
});

test('linha do log do sistema da Apple (ndjson) vira hora, nível e texto, e linha quebrada não vira registro', () => {
  const line = JSON.stringify({ timestamp: '2026-12-04 10:00:01.123456-0300', messageType: 'Error', subsystem: 'br.com.app', eventMessage: 'falhou ao conectar', processImagePath: '/x/App' });
  assert.deepEqual(appleLine(line), { ts: '2026-12-04T13:00:01.123Z', level: 'error', text: '[br.com.app] falhou ao conectar' });
  assert.equal(appleLine(JSON.stringify({ messageType: 'Fault', eventMessage: 'x' })).level, 'fatal');
  assert.equal(appleLine(JSON.stringify({ eventType: 'activityCreateEvent', eventMessage: 'send gesture actions' })).text, '');
  assert.equal(appleLine(JSON.stringify({ eventType: 'logEvent', messageType: 'Default', eventMessage: 'olá' })).text, 'olá');
  assert.equal(appleLine('{quebrado').text, '');
});

test('o evento nativo entra no fluxo de logs como a origem do aparelho, com o nível dele', () => {
  assert.deepEqual(observedLog({ kind: 'native', platform: 'android', level: 'warn', text: 'Choreographer: pulou quadros' }), { channel: 'android', severity: 'warn', message: 'Choreographer: pulou quadros' });
  assert.equal(observedLog({ kind: 'native', platform: 'windows', level: 'warn', text: 'x' }), null);
});

test('no Android o logcat acompanha o processo do app e entrega as linhas em lote; parar encerra o fluxo', async () => {
  const spawned = [];
  const spawn = (file, args) => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.kill = () => child.emit('close'); spawned.push({ file, args, child }); return child; };
  const batches = [];
  const native = startNativeLog({ platform: 'android', device: 'emulator-5554', appId: 'br.com.app', record: events => batches.push(...events), spawn, adb: async () => '/sdk/adb', pidOf: async () => '4321', retryMs: 10 });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(spawned[0].args, ['-s', 'emulator-5554', 'logcat', '-v', 'epoch', '-T', '1', '--pid=4321', '*:I']);
  spawned[0].child.stdout.write('1733306401.123  4321  4321 W Tag: devagar\n1733306402.000  4321  4321 I Tag: ok\n');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.deepEqual(batches.map(event => [event.level, event.text]), [['warn', 'Tag: devagar'], ['info', 'Tag: ok']]);
  await native.stop();
});

test('iPhone físico: nenhum fluxo é iniciado e o log diz, uma vez, por que o log do sistema não aparece', async () => {
  let started = false;
  const got = [];
  const native = startNativeLog({ platform: 'ios', device: 'iphone', appId: 'br.com.app', simulator: false, record: events => got.push(...events), spawn: () => { started = true; } });
  await native.stop();
  assert.equal(started, false);
  assert.equal(got.length, 1);
  assert.match(got[0].text, /não lê o log do sistema/);
  assert.doesNotMatch(got[0].text, /idevicesyslog|instalada/);
});

test('o Simulador filtra pelo processo do app, sem os subsistemas da Apple, e uma rajada de 2 000 linhas por segundo chega inteira ao store', async () => {
  const spawned = [];
  const spawn = (file, args) => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.kill = () => child.emit('close'); spawned.push({ args, child }); return child; };
  const batches = [];
  const native = startNativeLog({ platform: 'ios', device: 'UDID-1', appId: 'br.com.app', simulator: true, record: events => batches.push(events), spawn, xcrun: async () => '/usr/bin/xcrun', executableOf: async () => 'MeuApp', retryMs: 10 });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(spawned[0].args.slice(0, 5), ['simctl', 'spawn', 'UDID-1', 'log', 'stream']);
  const predicate = spawned[0].args.at(-1);
  assert(predicate.includes('process == "MeuApp"') && predicate.includes('NOT (subsystem BEGINSWITH "com.apple.")'));
  assert(spawned[0].args.includes('ndjson') && spawned[0].args.includes('info') && !spawned[0].args.includes('debug'));
  const line = n => JSON.stringify({ messageType: 'Info', eventMessage: `linha ${n}` });
  spawned[0].child.stdout.write(Array.from({ length: 2000 }, (_, n) => line(n)).join('\n') + '\n');
  await new Promise(resolve => setTimeout(resolve, 400));
  await native.stop();
  const all = batches.flat();
  assert.equal(all.length, 2000);
  assert(batches.every(batch => batch.length <= 500));
  assert.deepEqual(all.map(event => event.text).slice(0, 2), ['linha 0', 'linha 1']);
  assert(!all.some(event => /omitidas/.test(event.text)));
});

test('parar enquanto o pid ainda é procurado não deixa o logcat nascer depois', async () => {
  const spawned = [];
  const spawn = () => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.kill = () => child.emit('close'); spawned.push(child); return child; };
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const native = startNativeLog({ platform: 'android', device: 'emulator-5554', appId: 'br.com.app', record() {}, spawn, adb: async () => '/sdk/adb', pidOf: () => slow, retryMs: 10 });
  const stopping = native.stop();
  release('4321');
  await stopping;
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(spawned.length, 0);
});

test('parar durante a espera entre tentativas encerra na hora, sem esperar o intervalo', async () => {
  let looked = 0;
  const native = startNativeLog({ platform: 'android', device: 's', appId: 'br.com.app', record() {}, spawn: () => { throw new Error('não devia nascer'); }, adb: async () => '/sdk/adb', pidOf: async () => { looked++; return ''; }, retryMs: 60000 });
  await new Promise(resolve => setTimeout(resolve, 30));
  const started = Date.now();
  await native.stop();
  assert(Date.now() - started < 1000 && looked === 1);
});

test('um app calado não acorda ninguém: nenhum intervalo existe enquanto não chega linha', async () => {
  const intervals = []; const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (...args) => { intervals.push(args); return realSetInterval(...args); };
  try {
    const native = startNativeLog({ platform: 'android', device: 'emulator-5554', appId: 'br.com.app', record: () => {}, spawn: () => { throw new Error('não deveria subir'); }, adb: async () => { throw new Error('sem adb'); }, retryMs: 10 });
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(intervals.length, 0);
    await native.stop();
  } finally { globalThis.setInterval = realSetInterval; }
});

test('parar entrega a última linha, mesmo a que chega no fechamento do fluxo', async () => {
  const spawned = [];
  const spawn = (file, args) => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.kill = () => { child.stdout.write('1733306403.000  4321  4321 I Tag: ultima\n'); child.emit('close'); }; spawned.push({ file, args, child }); return child; };
  const batches = [];
  const native = startNativeLog({ platform: 'android', device: 'emulator-5554', appId: 'br.com.app', record: events => batches.push(...events), spawn, adb: async () => '/sdk/adb', pidOf: async () => '4321', retryMs: 10 });
  await new Promise(resolve => setTimeout(resolve, 30));
  await native.stop();
  assert.deepEqual(batches.map(event => event.text), ['Tag: ultima']);
});

test('no Android, vários processos do app viram um --pid cada', async () => {
  const spawned = [];
  const spawn = (file, args) => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.kill = () => child.emit('close'); spawned.push({ file, args, child }); return child; };
  const native = startNativeLog({ platform: 'android', device: 'emulator-5554', appId: 'br.com.app', record() {}, spawn, adb: async () => '/sdk/adb', pidOf: async () => '4321 4400', retryMs: 10 });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(spawned[0].args, ['-s', 'emulator-5554', 'logcat', '-v', 'epoch', '-T', '1', '--pid=4321', '--pid=4400', '*:I']);
  await native.stop();
});

test('log do Simulador: o que as bibliotecas do sistema dizem dentro do app fica como trace; erros do sistema e o que é do app continuam visíveis', () => {
  const RUNTIME = '/Library/Developer/CoreSimulator/Volumes/iOS_23F77/Library/Developer/CoreSimulator/Profiles/Runtimes/iOS 26.5.simruntime/Contents/Resources/RuntimeRoot';
  const line = (eventMessage, senderImagePath, messageType = 'Default', subsystem = '') => JSON.stringify({ timestamp: '2026-12-15 17:21:55.534000-0300', messageType, subsystem, eventMessage, senderImagePath });
  const system = [
    ['Loading Preferences From User Session CFPrefsD', `${RUNTIME}/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation`],
    ['container_query_t', `${RUNTIME}/usr/lib/system/libsystem_containermanager.dylib`],
    ['SecTrustEvaluateIfNecessary', `${RUNTIME}/System/Library/Frameworks/Security.framework/Security`],
    ["Successfully created a sandbox extension for '/Users/ana/Library/Developer/CoreSimulator/Devices/788C/data/WebsiteData/ResourceLoadStatistics'", `${RUNTIME}/System/Library/Frameworks/WebKit.framework/WebKit`],
    ['0x7fe3cd614d58 - WebsiteDataStore::WebsiteDataStore sessionID=1 identifier=null', `${RUNTIME}/System/Library/Frameworks/WebKit.framework/WebKit`],
  ];
  for (const [text, sender] of system) assert.equal(appleLine(line(text, sender)).level, 'trace', text);
  assert.equal(appleLine(line('algo falhou', `${RUNTIME}/System/Library/Frameworks/WebKit.framework/WebKit`, 'Error')).level, 'error', 'erro do sistema continua visível');
  assert.equal(appleLine(line('[FirebaseCore][I-COR000003] sem configure()', '/Users/ana/Library/Developer/CoreSimulator/Devices/788C/data/Containers/Bundle/Application/55EC/App.app/Frameworks/FirebaseCore.framework/FirebaseCore', 'Error', 'com.google.firebase')).level, 'error');
  assert.equal(appleLine(line('### Dynatrace On', '/Users/ana/Library/Developer/CoreSimulator/Devices/788C/data/Containers/Bundle/Application/55EC/App.app/App')).level, 'info', 'o que é do app não é rebaixado');
  assert.deepEqual(androidLine('1733306401.123  4321  4321 I Choreographer: Skipped 31 frames!'), { ts: '2024-12-04T10:00:01.123Z', level: 'trace', text: 'Choreographer: Skipped 31 frames!' });
  assert.equal(androidLine('1733306401.123  4321  4321 W Choreographer: algo').level, 'warn');
  assert.equal(androidLine('1733306401.123  4321  4321 I MeuApp: iniciou').level, 'info');
});
