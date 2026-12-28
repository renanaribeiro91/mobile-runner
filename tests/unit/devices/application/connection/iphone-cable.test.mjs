import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { watchIphone } from '../../../../../src/contexts/devices/application/connection/iphone-watch.mjs';
import { iphoneView } from '../../../../../src/contexts/devices/domain/identity/iphone/iphone-view.mjs';
import { reconnectWireless } from '../../../../../src/contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { captureCable, startCableScreen } from '../../../../../src/contexts/devices/infrastructure/ios/cable/cable-screen.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
const until = async check => { for (let i = 0; i < 500; i++) { if (check()) return; await turn(); } assert.fail('não aconteceu a tempo'); };
const jpeg = (width, height) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);

function helper() {
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: false, kill() { child.killed = true; } });
  const frames = [];
  const stream = startCableScreen({ name: 'iPhone de teste', emit: frame => frames.push(frame), helper: async () => '/auxiliar', start: () => child });
  return { child, frames, stream };
}

test('o cabo vem primeiro; no Wi-Fi a tela abre sozinha, na sessão e no Espelhamento; o app da Apple é a reserva', () => {
  assert.equal(iphoneView({ connection: 'usb', automator: true }), 'cable');
  assert.equal(iphoneView({ connection: 'wifi' }), 'automator');
  assert.equal(iphoneView({ connection: 'wifi', automatorOff: true }), 'mirroring');
  assert.equal(iphoneView({ connection: 'wifi', touch: true }), 'automator', 'a sessão no Wi-Fi abre a tela sozinha');
  assert.equal(iphoneView({ connection: 'usb', touch: true }), 'cable', 'o cabo mostra enquanto o controle abre');
  assert.equal(iphoneView({ connection: 'usb', touch: true, automator: true }), 'automator');
  assert.equal(iphoneView({ connection: 'wifi', touch: true, automatorOff: true }), 'mirroring');
});

test('a tela do cabo diz o tamanho uma vez, e de novo quando o aparelho gira', async () => {
  const { child, frames, stream } = helper();
  await turn();
  for (const [width, height] of [[390, 844], [390, 844], [844, 390]]) child.stdout.emit('data', jpeg(width, height));
  await until(() => frames.length >= 5);
  assert.deepEqual(frames.map(frame => frame.kind), ['meta', 'image', 'image', 'meta', 'image']);
  assert.deepEqual([frames[0].width, frames[0].interactive, frames[3].width], [390, false, 844]);
  stream.stop();
  assert.equal(child.killed, true);
});

test('o fim do auxiliar diz a causa que a pessoa resolve, e nada chega depois de parar', async () => {
  for (const [said, reason] of [['permission\n', 'IPHONE_CABLE_PERMISSION'], ['same-name\n', 'IPHONE_CABLE_SAME_NAME'], ['missing\n', 'DEVICE_UNREACHABLE'], ['', 'DEVICE_UNREACHABLE']]) {
    const { child, frames } = helper();
    await turn();
    child.stderr.emit('data', said); child.emit('close');
    assert.deepEqual(frames, [{ kind: 'end', reason }]);
  }
  const { child, frames, stream } = helper();
  await turn();
  stream.stop(); child.emit('close');
  assert.deepEqual(frames, []);
});

test('o print do cabo devolve a imagem ou a causa', async () => {
  const run = (error, stdout, stderr) => (file, args, options, done) => { assert.deepEqual(args, ['iPhone', 'png']); done(error, stdout, stderr); };
  assert.equal(String(await captureCable('iPhone', { helper: async () => '/a', run: run(null, Buffer.from('png'), '') })), 'png');
  await assert.rejects(captureCable('iPhone', { helper: async () => '/a', run: run(new Error(), '', 'permission\n') }), error => error.code === 'IPHONE_CABLE_PERMISSION');
});

test('a tela da sessão segue o cabo: some, diz por quê e volta sozinha; no Wi-Fi, ligar o cabo troca a imagem', async () => {
  let phone = { name: 'iPhone', connection: 'usb' };
  const opened = [], frames = [];
  const open = kind => emit => { const item = { kind, emit, stopped: false, stop() { item.stopped = true; } }; opened.push(item); return item; };
  const watch = watchIphone({ look: async () => phone, cable: (name, emit) => open('cabo')(emit), mirroring: open('apple'), emit: frame => frames.push(frame), explain: reason => reason, wait: turn });
  await until(() => opened.length === 1);
  phone = undefined; opened[0].emit({ kind: 'end', reason: 'DEVICE_UNREACHABLE' });
  await until(() => frames.some(frame => frame.kind === 'lost'));
  phone = { name: 'iPhone', connection: 'wifi' };
  await until(() => opened.length === 2);
  assert.equal(opened[1].kind, 'apple');
  phone = { name: 'iPhone', connection: 'usb' };
  await until(() => opened.length === 3);
  assert.deepEqual([opened[1].stopped, opened[2].kind], [true, 'cabo']);
  watch.stop();
  assert.equal(opened[2].stopped, true);
  assert.ok(!frames.some(frame => frame.kind === 'end'));
});

test('só o Android ligado por endereço é chamado de novo', async () => {
  const asked = [];
  const exec = answer => async (file, args) => { asked.push(args); return answer; };
  assert.equal(await reconnectWireless('adb', '192.168.0.9:5555', exec('connected to 192.168.0.9:5555')), true);
  assert.equal(await reconnectWireless('adb', '192.168.0.9:5555', exec("failed to connect to '192.168.0.9:5555'")), false);
  assert.equal(await reconnectWireless('adb', 'R58N123', exec('')), false);
  assert.deepEqual(asked, [['connect', '192.168.0.9:5555'], ['connect', '192.168.0.9:5555'], ['disconnect', '192.168.0.9:5555']], 'quem não respondeu não fica na lista do adb');
});
