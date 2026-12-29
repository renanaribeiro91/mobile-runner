import assert from 'node:assert/strict';
import test from 'node:test';
import { createAirplayReceiver } from '../../../../../../src/contexts/devices/infrastructure/ios/airplay/receiver/airplay-receiver.mjs';
import { airplayPhone } from './airplay-phone.mjs';

const until = async check => { for (let i = 0; i < 400; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail('não aconteceu a tempo'); };
const SPS = Buffer.from([0x67, 100, 0, 31, 0xac]), PPS = Buffer.from([0x68, 0xee]), WHOLE = Buffer.from([0x65, 1, 2, 3]), CHANGE = Buffer.from([0x41, 9, 8]);
const START = Buffer.from([0, 0, 0, 1]);

function receiving(options = {}) {
  const offers = [];
  const receiver = createAirplayReceiver({ announce: offer => { const item = { ...offer, stopped: false, stop() { item.stopped = true; } }; offers.push(item); return item; }, watchName: ({ onName }) => { onName('Mobile Runner'); return { stop() {} }; }, ...options });
  const watch = name => { const seen = { frames: [], opens: 0, ends: 0 }; const { stop } = receiver.watch(name, { onOpen: () => { seen.opens++; }, onFrame: frame => seen.frames.push(frame), onEnd: () => { seen.ends++; } }); return Object.assign(seen, { stop }); };
  return { receiver, offers, watch };
}

test('o iPhone que escolheu este computador aparece ao vivo, e quem abre depois recebe a imagem de agora', async () => {
  const { receiver, offers, watch } = receiving();
  const first = watch('iPhone da Ana');
  await until(() => offers.length);
  const phone = await airplayPhone({ port: offers[0].port, name: 'iPhone da Ana' });
  assert.deepEqual([phone.proved, phone.setups, phone.entered], [200, [[200, 142], [200, 32]], 200]);
  await phone.open();
  phone.parameters(SPS, PPS, 888, 1920); phone.picture(WHOLE); phone.picture(CHANGE);
  await until(() => first.frames.length === 3);
  assert.equal(first.opens, 1);
  assert.deepEqual(first.frames[0], { kind: 'meta', width: 888, height: 1920 });
  assert.deepEqual([first.frames[1].key, Buffer.from(first.frames[1].data)], [true, Buffer.concat([START, SPS, START, PPS, START, WHOLE])]);
  assert.deepEqual([first.frames[2].key, Buffer.from(first.frames[2].data)], [false, Buffer.concat([START, CHANGE])]);
  const late = watch('iPhone da Ana');
  assert.deepEqual(late.frames.map(({ kind, past }) => [kind, past]), [['meta', undefined], ['video', true], ['video', undefined]]);
  phone.leave();
  await until(() => first.ends && late.ends);
  assert.equal(offers.length, 1);
  receiver.stop();
  assert.equal(offers[0].stopped, true);
});

test('um iPhone que ninguém pediu é recusado', async () => {
  const { receiver, offers, watch } = receiving();
  const mine = watch('iPhone da Ana');
  await until(() => offers.length);
  const other = await airplayPhone({ port: offers[0].port, name: 'iPhone do Beto' });
  assert.equal(other.entered, 401);
  assert.deepEqual([mine.opens, mine.frames.length], [0, 0]);
  other.leave(); receiver.stop();
});

test('sair da tela por um momento não derruba o iPhone; passado o tempo, ele é solto e o Runner sai da lista', async () => {
  const { offers, watch } = receiving({ lingerMs: 120 });
  const first = watch('iPhone');
  await until(() => offers.length);
  const phone = await airplayPhone({ port: offers[0].port, name: 'iPhone' });
  await phone.open();
  phone.parameters(SPS, PPS, 888, 1920); phone.picture(WHOLE);
  await until(() => first.frames.length === 2);
  first.stop();
  phone.picture(CHANGE);
  await new Promise(resolve => setTimeout(resolve, 40));
  const back = watch('iPhone');
  assert.equal(back.opens, 1);
  assert.equal(back.frames.length, 3);
  back.stop();
  await until(() => phone.closed && offers[0].stopped);
  phone.leave();
});

test('o nome que muda na rede é anunciado de novo, e quem espera o iPhone fica sabendo', async () => {
  let rename;
  const { receiver, offers } = receiving({ watchName: ({ onName }) => { rename = onName; onName('Mobile Runner'); return { stop() {} }; } });
  const told = [];
  const { stop } = receiver.watch('iPhone', { onOpen() {}, onFrame() {}, onEnd() {}, onName: () => told.push(receiver.name) });
  await until(() => offers.length);
  assert.deepEqual([receiver.name, told], ['Mobile Runner', []]);
  rename('Mobile Runner 2');
  assert.deepEqual([offers.length, offers[0].stopped, offers[1].services[0].instance, told], [2, true, 'Mobile Runner 2', ['Mobile Runner 2']]);
  stop(); receiver.stop();
});
