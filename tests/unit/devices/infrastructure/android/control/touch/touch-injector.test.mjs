import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTouchInjector } from '../../../../../../../src/contexts/devices/infrastructure/android/control/touch/touch-injector.mjs';
import { encodeTouch } from '../../../../../../../src/contexts/devices/infrastructure/android/control/touch/touch-message.mjs';
import { TOUCH_OPTIONS } from '../../../../../../../src/contexts/devices/infrastructure/android/control/touch/touch-injector.constants.mjs';
import { prepareServer, serverOptions, vendoredServer } from '../../../../../../../src/contexts/devices/infrastructure/android/server/phone-server.mjs';

const hex = buffer => buffer.toString('hex');
const SERVER = async () => ({ file: '/app/vendor/scrcpy-server-v5.0.1', version: '5.0.1' });

/** adb, the server's `adb shell` process and the socket to it, as fakes that record what they were asked. */
function rig({ refuse = 0, exitsAt, startOutput = '' } = {}) {
  const calls = []; const spawned = []; const sockets = [];
  let refused = 0;
  const exec = async args => { calls.push(args); return args[0] === 'forward' && args[1] === 'tcp:0' ? '41234\n' : ''; };
  const spawnProcess = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: false, file, args, options });
    child.kill = () => { child.killed = true; child.emit('exit'); };
    spawned.push(child);
    if (startOutput) setImmediate(() => child.stderr.emit('data', startOutput));
    if (exitsAt === spawned.length) setImmediate(() => child.emit('exit'));
    return child;
  };
  const connect = ({ host, port }) => {
    const socket = Object.assign(new EventEmitter(), { host, port, written: [], destroyed: false });
    socket.setNoDelay = () => {};
    socket.resume = () => {};
    socket.write = (data, done) => { socket.written.push(data); done?.(); return true; };
    socket.destroy = () => { if (socket.destroyed) return; socket.destroyed = true; setImmediate(() => socket.emit('close')); };
    sockets.push(socket);
    if (refused < refuse) { refused++; setImmediate(() => socket.destroy()); return socket; }
    setImmediate(() => socket.emit('data', Buffer.from([0])));
    return socket;
  };
  const injector = createTouchInjector({ device: 'emulator-5554', adb: async () => '/sdk/platform-tools/adb', exec, server: SERVER, spawnProcess, connect, newScid: () => '0badf00d', sleep: async () => {} });
  return { injector, calls, spawned, sockets };
}

test('a mensagem de toque tem o layout do scrcpy v5.0.1, byte a byte (big-endian, 32 bytes)', () => {
  // ControlMessageReader.parseInjectTouchEvent: action u8, pointerId i64, parsePosition (x i32, y i32, w u16, h u16), pressure u16, actionButton i32, buttons i32.
  const message = (action, x, y, pressure) => ['02', action, 'fffffffffffffffe', x, y, '0000', '0000', pressure, '00000000', '00000000'].join('');
  assert.equal(hex(encodeTouch('down', 300, 1200)), message('00', '0000012c', '000004b0', 'ffff'));
  assert.equal(hex(encodeTouch('move', 301, 1199)), message('02', '0000012d', '000004af', 'ffff'));
  assert.equal(hex(encodeTouch('up', 300, 1200)), message('01', '0000012c', '000004b0', '0000'));
  assert.equal(hex(encodeTouch('cancel', 5, 6)), message('03', '00000005', '00000006', '0000'));
  assert.equal(encodeTouch('up', 0, 0).length, 32);
  assert.equal(encodeTouch('down', 5.6, 6.4).readInt32BE(10), 6);
});

test('a pressão vai a 1.0 enquanto o dedo toca e a 0 ao levantar', () => {
  assert.equal(encodeTouch('down', 1, 1).readUInt16BE(22), 0xffff);
  assert.equal(encodeTouch('move', 1, 1).readUInt16BE(22), 0xffff);
  assert.equal(encodeTouch('up', 1, 1).readUInt16BE(22), 0);
  assert.equal(encodeTouch('cancel', 1, 1).readUInt16BE(22), 0);
});

test('o servidor sobe só para toque: sem vídeo, áudio, relógio, tela ligada nem cleanup', () => {
  assert.deepEqual(serverOptions('0badf00d', TOUCH_OPTIONS), ['scid=0badf00d', 'log_level=error', 'tunnel_forward=true', 'audio=false', 'cleanup=false', 'power_on=false',
    'send_device_meta=false', 'send_dummy_byte=true', 'video=false', 'control=true', 'clipboard_autosync=false']);
});

test('ciclo de vida: push, forward, servidor sem shell, conexão que espera o servidor escutar e uma conexão para todos os gestos', async () => {
  const { injector, calls, spawned, sockets } = rig({ refuse: 2 });
  await injector.touch('down', 10, 20);
  await injector.touch('move', 11, 21);
  await injector.touch('up', 11, 21);
  assert.deepEqual(calls, [['push', '/app/vendor/scrcpy-server-v5.0.1', '/data/local/tmp/mobile-runner-scrcpy.jar'], ['forward', 'tcp:0', 'localabstract:scrcpy_0badf00d']]);
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].file, '/sdk/platform-tools/adb');
  assert.deepEqual(spawned[0].args, ['-s', 'emulator-5554', 'shell', 'CLASSPATH=/data/local/tmp/mobile-runner-scrcpy.jar', 'app_process', '/', 'com.genymobile.scrcpy.Server', '5.0.1', ...serverOptions('0badf00d', TOUCH_OPTIONS)]);
  assert.equal(spawned[0].options.shell, false);
  assert.equal(sockets.length, 3, 'duas tentativas recusadas (o servidor ainda subia) e a terceira conectou');
  assert.deepEqual(sockets.map(socket => socket.port), [41234, 41234, 41234]);
  assert.deepEqual(sockets[2].written.map(hex), [hex(encodeTouch('down', 10, 20)), hex(encodeTouch('move', 11, 21)), hex(encodeTouch('up', 11, 21))]);
  assert.equal(injector.connected(), true);
});

test('parar fecha o socket, mata o servidor, devolve a porta e apaga o arquivo; depois disso nada recomeça', async () => {
  const { injector, calls, spawned, sockets } = rig();
  await injector.touch('down', 1, 2);
  calls.length = 0;
  await injector.stop();
  assert.equal(sockets[0].destroyed, true);
  assert.equal(spawned[0].killed, true);
  assert.deepEqual(calls, [['forward', '--remove', 'tcp:41234'], ['shell', 'rm', '-f', '/data/local/tmp/mobile-runner-scrcpy.jar']]);
  assert.equal(injector.connected(), false);
  await assert.rejects(injector.touch('down', 1, 2), /encerrado/);
  assert.equal(spawned.length, 1);
  await injector.stop();
});

test('se o servidor cai, o próximo toque sobe outro uma vez; se nem assim sobe, falha com o motivo', async () => {
  const { injector, spawned, sockets } = rig();
  await injector.touch('down', 1, 2);
  spawned[0].emit('exit');
  await injector.touch('up', 1, 2);
  assert.equal(spawned.length, 2);
  assert.equal(sockets.at(-1).written.length, 1);

  const broken = rig({ exitsAt: 1, refuse: 1000, startOutput: 'java.lang.IllegalArgumentException: Missing client version' });
  await assert.rejects(broken.injector.touch('down', 1, 2), /não subiu: java\.lang\.IllegalArgumentException: Missing client version/);
  assert.equal(broken.spawned[0].killed, true);
  assert.ok(broken.calls.some(call => call[0] === 'forward' && call[1] === '--remove'), 'a porta aberta volta ao adb quando o servidor não sobe');
});

test('uma conexão que quebra ao escrever é refeita uma vez; um servidor que não sobe não é tentado duas vezes', async () => {
  const { injector, spawned, sockets } = rig();
  await injector.touch('down', 1, 2);
  sockets[0].write = (_data, done) => done(new Error('EPIPE'));
  await injector.touch('move', 3, 4);
  assert.equal(spawned.length, 2);
  assert.equal(spawned[0].killed, true);
  assert.deepEqual(sockets.at(-1).written.map(hex), [hex(encodeTouch('move', 3, 4))]);
  const never = rig({ refuse: 1000 });
  await assert.rejects(never.injector.touch('down', 1, 2));
  assert.equal(never.spawned.length, 1);
});

test('um servidor que nunca escuta falha depois das tentativas, sem processo nem porta sobrando', async () => {
  const { injector, spawned, calls } = rig({ refuse: 1000 });
  await assert.rejects(injector.touch('down', 1, 2), /não subiu no aparelho a tempo/);
  assert.equal(spawned[0].killed, true);
  assert.deepEqual(calls.at(-1), ['forward', '--remove', 'tcp:41234']);
  assert.equal(injector.connected(), false);
});

test('o servidor embutido só vale com o SHA-256 fixado; um arquivo trocado é recusado', async () => {
  const real = await vendoredServer();
  assert.equal(real.version, '5.0.1');
  assert.match(real.file, /vendor[\\/]scrcpy[\\/]scrcpy-server-v5\.0\.1$/);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'scrcpy-pin-'));
  try {
    await cp(new URL('../../../../../../../vendor/scrcpy/scrcpy-server.json', import.meta.url), path.join(directory, 'scrcpy-server.json'));
    await writeFile(path.join(directory, 'scrcpy-server-v5.0.1'), 'outro conteúdo');
    await assert.rejects(vendoredServer(new URL(`file://${directory}/`)), /SHA-256/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('o celular da lista fica pronto uma vez só: o arquivo que ele já tem não é enviado de novo, e quem falhou tenta outra vez', async () => {
  const calls = []; let has = false, works = false;
  const exec = async args => { calls.push(args.slice(0, 2).join(' ')); if (args[1] === 'sha256sum') return has ? 'abc  arquivo' : ''; if (args[0] === 'push' && !works) throw new Error('caiu'); return ''; };
  const server = async () => ({ ...await SERVER(), sha256: 'abc' });
  await prepareServer('pronto1', exec, server);
  works = true;
  await prepareServer('pronto1', exec, server); await prepareServer('pronto1', exec, server);
  assert.equal(calls.filter(call => call.startsWith('push')).length, 2);
  has = true; calls.length = 0;
  await prepareServer('pronto2', exec, server);
  assert.deepEqual(calls, ['shell sha256sum', 'shell CLASSPATH=/data/local/tmp/mobile-runner-scrcpy.jar']);
});
