import test from 'node:test';
import assert from 'node:assert/strict';
import { currentLocation, lastKnownAndroid } from '../../../../../src/contexts/devices/application/connection/device-location.mjs';

const dump = `Location Manager State:\n  Last Known Locations:\n    gps: Location[gps -23.550520,-46.633308 hAcc=5.0 et=+1h2m]\n    passive: Location[passive 10.0,20.0 hAcc=1]`;

test('Android: a última posição conhecida sai do dumpsys; sem posição, diz que não há', async () => {
  assert.deepEqual(lastKnownAndroid(dump), { latitude: -23.55052, longitude: -46.633308 });
  assert.equal(lastKnownAndroid('Last Known Locations:\n  (none)'), null);
  assert.equal(lastKnownAndroid('Location[gps 99.0,10.0 hAcc=1]'), null);
  assert.deepEqual(await currentLocation({ platform: 'android', adb: async () => dump }), { latitude: -23.55052, longitude: -46.633308 });
  assert.deepEqual(await currentLocation({ platform: 'android', adb: async () => 'nada' }), { reason: 'O aparelho ainda não tem uma posição conhecida.' });
  assert.deepEqual(await currentLocation({ platform: 'android', adb: async () => { throw new Error('offline'); } }), { reason: 'O aparelho ainda não tem uma posição conhecida.' });
});

test('navegador: a geolocalização da página, emulada ou real; sem ela, não inventa', async () => {
  assert.deepEqual(await currentLocation({ platform: 'web', evaluate: async () => ({ result: { value: { latitude: 38.7, longitude: -9.1 } } }) }), { latitude: 38.7, longitude: -9.1 });
  assert.deepEqual(await currentLocation({ platform: 'web', evaluate: async () => ({ result: { value: null } }) }), { reason: 'O aparelho ainda não tem uma posição conhecida.' });
});

test('Simulador e iPhone não informam a posição: a dica diz isso e nenhum valor é inventado', async () => {
  for (const platform of ['ios', undefined]) assert.deepEqual(await currentLocation({ platform }), { reason: 'O aparelho não informa a posição atual.' });
});
