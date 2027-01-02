import assert from 'node:assert/strict';
import test from 'node:test';
import { answersAt, createWifiPresence } from '../../../../../../src/contexts/devices/infrastructure/connection/presence/wifi-presence.mjs';

const place = { host: 'celular.local', port: 1 }, phone = { id: 'a', place };
/** Each phone answers what its list says, in order, and keeps the last. */
function presence(...said) { let asked = 0; const gone = createWifiPresence({ answers: async () => said[Math.min(asked++, said.length - 1)] }); return { look: async phones => [...await gone(phones)], asked: () => asked }; }

test('o celular que respondia e se cala três vezes seguidas saiu; quando responde de novo, voltou na primeira', async () => {
  const one = presence(true, false, false, false, false, true);
  assert.deepEqual(await one.look([phone]), []);
  assert.deepEqual(await one.look([phone]), ['a']);
  assert.equal(one.asked(), 4);
  assert.deepEqual(await one.look([phone]), ['a'], 'enquanto está fora, uma pergunta basta');
  assert.equal(one.asked(), 5);
  assert.deepEqual(await one.look([phone]), []);
});

test('um silêncio só, no meio, é o Wi-Fi piscando', async () => {
  const one = presence(true, false, true);
  await one.look([phone]);
  assert.deepEqual(await one.look([phone]), []);
});

test('o celular que nunca respondeu, ou sem endereço conhecido, não é dado como fora', async () => {
  assert.deepEqual(await presence(false).look([phone]), []);
  assert.deepEqual(await presence(false).look([{ id: 'b' }]), []);
  const one = presence(true, false);
  await one.look([phone]); await one.look([]);
  assert.deepEqual(await one.look([phone]), [], 'em outra rede a conta recomeça');
});

test('a conexão de conferir fecha na hora, e quem não responde não prende a lista', async () => {
  let closed = 0;
  assert.equal(await answersAt(place, null, async () => ({ destroy: () => { closed++; } })), true);
  assert.equal(closed, 1);
  assert.equal(await answersAt(place, null, async () => { throw new Error('DEVICE_CONNECT_FAILED'); }), false);
  const began = Date.now();
  assert.equal(await answersAt(place, null, () => new Promise(() => { setTimeout(() => {}, 1500); })), false);
  assert.ok(Date.now() - began < 1400);
});
