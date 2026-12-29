import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { putImage } from '../../../../../../src/contexts/devices/infrastructure/ios/native-screen/iphone-image.mjs';
import { createIphoneScreens, iphoneHelper } from '../../../../../../src/contexts/devices/infrastructure/ios/native-screen/iphone-screen.mjs';
import { macIdentity, openTunnel, phonePorts } from '../../../../../../src/contexts/devices/infrastructure/ios/native-screen/iphone-tunnel.mjs';

const PHONE = 'iphone:00000000-0000-0000-0000-000000000001', IOS = { id: PHONE, ios: 27 };
const turn = () => new Promise(resolve => setImmediate(resolve));
const part = (kind, content) => { const data = Buffer.from(content), head = Buffer.alloc(5); head.writeUInt32BE(data.length); head[4] = kind; return Buffer.concat([head, data]); };
const size = (width, height, turned = 0) => part(1, JSON.stringify({ width, height, turn: turned }));

function setup(options = {}) {
  const children = [], frames = [], held = [];
  let clock = 0;
  const start = (file, args) => {
    const child = Object.assign(new EventEmitter(), { args, typed: [], stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => { child.killed = true; } });
    child.stdin = { on() {}, write: text => child.typed.push(text) };
    children.push(child);
    return child;
  };
  const screens = createIphoneScreens({ helper: async () => '/auxiliar', tunnel: async id => [id, 'mac', 'eu', '1,2'], hold: id => { held.push(id); return () => held.push('solto'); }, prepare: async () => {}, start, now: () => clock, ...options });
  const settle = async () => { for (let i = 0; i < 8; i++) await turn(); };
  const show = async () => { const stream = screens.show(PHONE, frame => frames.push(frame)); await settle(); return { stream, child: children.at(-1) }; };
  const ends = async (child, said) => { child.stderr.emit('data', `${said}\n`); child.emit('close'); await settle(); };
  return { screens, children, frames, held, show, ends, settle, later: ms => { clock += ms; } };
}

test('a tela do iPhone abre com o vídeo e o toque, mesmo que as partes cheguem cortadas, e o túnel fica aberto só enquanto ela está', async () => {
  const { screens, frames, held, show } = setup();
  const { stream, child } = await show();
  assert.deepEqual(child.args, ['show', PHONE.slice(7), 'mac', 'eu', '1,2']);
  const all = Buffer.concat([size(1000, 2000), part(2, 'inteira'), part(3, 'mudança')]);
  for (let at = 0; at < all.length; at += 7) child.stdout.emit('data', all.subarray(at, at + 7));
  assert.deepEqual(frames.map(({ kind, key }) => [kind, key]), [['meta', undefined], ['video', true], ['video', false]]);
  assert.equal(String(Buffer.from(frames[1].data)), 'inteira');
  assert.deepEqual(held, [PHONE.slice(7)]);
  await screens.touch(PHONE, 'down', 250, 1000);
  assert.deepEqual(child.typed, ['down 0.25 0.5\n']);
  stream.stop();
  assert.equal(held.at(-1), 'solto');
  assert.equal(screens.canTouch(PHONE), false);
});

test('deitado, a pessoa vê a imagem deitada e o toque vale na medida que ela vê', async () => {
  const { screens, frames, show } = setup();
  const { child } = await show();
  child.stdout.emit('data', size(1000, 2000, 90));
  assert.deepEqual([frames[0].width, frames[0].height, frames[0].cut], [2000, 1000, { width: 1000, height: 2000, turn: 90 }]);
  await screens.touch(PHONE, 'down', 500, 500);
  assert.deepEqual(child.typed, ['down 0.25 0.5\n']);
});

test('sem o componente da Apple, ele é colocado uma vez e a tela abre em seguida, sem aviso de queda', async () => {
  let prepared = 0;
  const { children, frames, show, ends } = setup({ prepare: async () => { prepared++; } });
  const { child } = await show();
  await ends(child, 'image');
  assert.deepEqual([prepared, children.length, frames], [1, 2, []]);
  children[1].stdout.emit('data', size(10, 20));
  assert.equal(frames[0].kind, 'meta');
});

test('quem fecha a tela enquanto o componente é colocado não a vê abrir de novo', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const { children, frames, show, ends, settle } = setup({ prepare: () => promise });
  const { stream, child } = await show();
  await ends(child, 'image');
  stream.stop(); resolve(); await settle();
  assert.deepEqual([children.length, frames], [1, []]);
});

test('com o controle em uso nada é trocado no iPhone: ele aparece do outro jeito e este é tentado de novo depois', async () => {
  let prepared = 0;
  const { screens, frames, show, ends, later } = setup({ inUse: () => true, prepare: async () => { prepared++; } });
  await ends((await show()).child, 'image');
  assert.deepEqual([prepared, frames.at(-1).kind, screens.offered(IOS)], [0, 'end', false]);
  later(300001);
  assert.equal(screens.offered(IOS), true);
});

test('três aberturas sem imagem passam para o outro jeito, e uma imagem zera a conta', async () => {
  const { screens, show, ends } = setup();
  for (let time = 0; time < 2; time++) await ends((await show()).child, 'tunnel');
  assert.equal(screens.offered(IOS), true);
  const { child } = await show();
  child.stdout.emit('data', size(10, 20)); await ends(child, 'gone');
  for (let time = 0; time < 3; time++) await ends((await show()).child, 'tunnel');
  assert.equal(screens.offered(IOS), false);
});

test('um iOS que não oferece a própria tela nem é tentado', () => {
  const { screens } = setup();
  assert.deepEqual([26, 27, 28, undefined].map(ios => screens.offered({ id: PHONE, ios })), [false, true, true, false]);
});

test('o componente antigo sai antes de o novo entrar, e um iPhone sem nenhum recebe o novo do mesmo jeito', async () => {
  const done = [];
  const exec = async (file, args) => { done.push(args.join(' ')); if (args[0] === 'unmount') throw new Error('nada montado'); };
  const deps = { folder: async () => '/imagem', open: async (id, how) => { assert.equal(how.inside, true); return ['t']; }, exec, alone: async (id, work) => work(), keep: async (id, work) => work(), settle: async () => {} };
  await putImage('x', async () => '/auxiliar', deps);
  assert.deepEqual(done, ['unmount t', 'install t /imagem']);
});

test('o túnel é o que o macOS mantém: endereço dos dois lados, identidade do Mac e portas abertas, a mais nova primeiro', async () => {
  const list = `tcp6 0 0 fd12:34:56::2.50100 fd12:34:56::1.52000 ESTABLISHED\ntcp6 0 0 fd12:34:56::2.50101 fd12:34:56::1.55555 ESTABLISHED\ntcp6 0 0 fd12:34:56::2.50102 fd12:34:56::1.60000 SYN_SENT\ntcp6 0 0 fd99::2.1 fd99::1.61000 ESTABLISHED`;
  assert.deepEqual(phonePorts(list, 'fd12:34:56::1'), [55555, 52000]);
  const dump = 'Local device\n\tUUID: 00000000-0000-0000-0000-00000000000A\nFound x\n\tUUID: 00000000-0000-0000-0000-00000000000B';
  assert.equal(macIdentity(dump), '00000000-0000-0000-0000-00000000000A');
  const ctl = async args => args[0] === 'list' ? { devices: [{ identifier: 'x', connectionProperties: { tunnelState: 'connected', tunnelIPAddress: 'fd12:34:56::1' } }] } : {};
  const deps = { ctl, exec: async file => file.endsWith('netstat') ? list : dump, interfaces: () => ({ utun9: [{ family: 'IPv6', address: 'fd12:34:56::2' }] }) };
  assert.deepEqual(await openTunnel('x', deps), ['fd12:34:56::1', 'fd12:34:56::2', '00000000-0000-0000-0000-00000000000A', '55555,52000']);
  await assert.rejects(openTunnel('outro', deps), { code: 'DEVICE_UNREACHABLE' });
});

test('o túnel que já está aberto é usado na hora; o que estava fechado é esperado abrir', async () => {
  for (const wasOpen of [true, false]) {
    let open = wasOpen, looks = 0;
    const { promise, resolve } = Promise.withResolvers();
    const ctl = async args => { if (args[0] !== 'list') return promise; looks++; return { devices: [{ identifier: 'x', connectionProperties: open ? { tunnelState: 'connected', tunnelIPAddress: 'fd12:34:56::1' } : {} }] }; };
    const opening = openTunnel('x', { ctl, exec: async file => file.endsWith('netstat') ? 'tcp6 0 0 a.1 fd12:34:56::1.5 ESTABLISHED' : 'UUID: 00000000-0000-0000-0000-00000000000A', interfaces: () => ({ utun9: [{ family: 'IPv6', address: 'fd12:34:56::2' }] }) });
    if (!wasOpen) { await turn(); open = true; resolve({}); }
    assert.equal((await opening)[0], 'fd12:34:56::1');
    assert.equal(looks, wasOpen ? 1 : 2);
  }
});

test('o programa que vem com o Runner confere com o que foi fixado, nos dois processadores de Mac', async () => {
  for (const arch of ['arm64', 'x64']) assert.match(await iphoneHelper(undefined, arch), new RegExp(`iphone-screen-${arch}$`));
});
