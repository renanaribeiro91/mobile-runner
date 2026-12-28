import assert from 'node:assert/strict';
import test from 'node:test';
import { pairAndroid } from '../../../../../../src/contexts/devices/infrastructure/android/wireless/adb-pairing.mjs';
import { findWireless, wirelessStep } from '../../../../../../src/contexts/devices/infrastructure/android/wireless/adb-wireless.mjs';

const wait = async () => {};
const way = async (address, attempt) => { const result = await attempt(address); return result === 'done' ? { result, at: address } : { result }; };
const at = (address, name = 'adb-R58A-x1') => ({ name, address });

/** The network and the phone answer as told; `paired` changes as the phone accepts the code. */
function phone({ hears = () => [], accepts = () => true, connects = true, blocked = false, listed = '' }) {
  const calls = [], state = { paired: false };
  const exec = async (_adb, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'pair') { if (!accepts(args[1], args[2])) throw new Error('Failed: Wrong password'); state.paired = true; return 'Successfully paired'; }
    if (args[0] === 'connect') return connects ? `connected to ${args[1]}` : blocked ? `failed to connect to '${args[1]}': No route to host` : `failed to authenticate to ${args[1]}`;
    return args[0] === 'devices' ? `List of devices attached\n${listed}` : '';
  };
  let asked = 0;
  const listen = async use => use(async service => hears(service, { ...state, asked: ++asked }));
  return { calls, pair: code => pairAndroid(code, { adb: async () => 'adb', exec, listen, wait, way }), find: (now, again) => findWireless('adb', { exec, listen, wait, way, again, now: () => now }), step: now => wirelessStep('adb', { exec, listen, wait, way, now: () => now }) };
}

test('o celular que mostra o código é achado sozinho, pareado e conectado, sem endereço nem cabo', async () => {
  const one = phone({ hears: (service, { paired, asked }) => service === 'pairing' ? asked > 2 ? [at('10.0.0.7:37000')] : [] : paired ? [at('10.0.0.9:1'), at('10.0.0.7:41000')] : [] });
  assert.deepEqual(await one.pair('123456'), { connected: true });
  assert.deepEqual(one.calls, ['pair 10.0.0.7:37000 123456', 'connect 10.0.0.7:41000']);
});

test('código recusado, celular fora da rede e celular que não responde dizem cada um o seu motivo', async () => {
  const asking = service => service === 'pairing' ? [at('10.0.0.7:37000')] : [];
  await assert.rejects(phone({ hears: asking, accepts: () => false }).pair('000000'), { code: 'ANDROID_PAIR_REFUSED' });
  await assert.rejects(phone({}).pair('123456'), { code: 'ANDROID_PAIR_NOT_FOUND' });
  await assert.rejects(phone({ hears: asking }).pair('123456'), { code: 'ANDROID_PAIR_NOT_CONNECTED' });
});

test('com dois celulares mostrando código, vale o que aceita o número digitado', async () => {
  const two = phone({ hears: service => service === 'pairing' ? [at('10.0.0.6:1'), at('10.0.0.7:37000')] : [at('10.0.0.7:41000')], accepts: address => address === '10.0.0.7:37000' });
  assert.deepEqual(await two.pair('123456'), { connected: true });
});

test('o celular já liberado que aparece no Wi-Fi é conectado sozinho; o que já está ligado não é chamado de novo', async () => {
  const near = phone({ hears: () => [at('10.0.0.7:41000', 'adb-NOVO-a'), at('10.0.0.8:5', 'adb-LIGADO-b')], listed: 'adb-LIGADO-b._adb-tls-connect._tcp\tdevice\n' });
  await near.find(100000);
  assert.deepEqual(near.calls.filter(call => call.startsWith('connect')), ['connect 10.0.0.7:41000']);
  const again = phone({ hears: () => [at('10.0.0.7:41000')] });
  await again.find(101000);
  assert.deepEqual(again.calls, [], 'procurar logo em seguida não repete');
  await again.find(101000, true);
  assert.ok(again.calls.includes('connect 10.0.0.7:41000'), 'a pessoa que pede de novo não espera');
});

test('o celular que ainda não liberou este computador não fica pendurado na lista', async () => {
  const stranger = phone({ hears: () => [at('10.0.0.5:9')], connects: false });
  await stranger.find(200000);
  assert.deepEqual(stranger.calls, ['devices', 'connect 10.0.0.5:9', 'disconnect 10.0.0.5:9']);
});

test('a tela sabe até onde o celular chegou: sem sinal, falta liberar ou mostrando o código', async () => {
  const seen = async (hears, connects, now) => { const near = phone({ hears, connects }); await near.find(now); return near.step(now); };
  assert.equal(await seen(() => [], true, 300000), 'none');
  const cut = phone({ hears: service => service === 'connect' ? [at('10.0.0.5:9')] : [], connects: false, blocked: true });
  await cut.find(350000);
  assert.equal(cut.step(350000), 'blocked', 'anunciado na rede e fora do alcance não é falta de liberar');
  assert.equal(await seen(service => service === 'connect' ? [at('10.0.0.5:9')] : [], false, 400000), 'allow');
  assert.equal(await seen(service => service === 'connect' ? [at('10.0.0.5:9')] : [at('10.0.0.5:8')], false, 500000), 'code');
  assert.equal(await seen(service => service === 'connect' ? [at('10.0.0.5:9')] : [], true, 600000), 'none', 'quem entrou aparece na lista, não aqui');
});
