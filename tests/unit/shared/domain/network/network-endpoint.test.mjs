import test from 'node:test';
import assert from 'node:assert/strict';
import { endpointFor, isRunnerEndpointUrl } from '../../../../../src/shared/domain/network/network-endpoint.mjs';
import { resolveEndpoint, lanAddress } from '../../../../../src/contexts/device-route/infrastructure/dns/endpoint-resolver.mjs';

test('each audience gets the address it can actually reach, and only Runner-shaped URLs are accepted', () => {
  assert.equal(endpointFor({ audience: 'ios-simulator', port: 8100 }).url, 'http://127.0.0.1:8100/');
  assert.equal(endpointFor({ audience: 'android-adb-reverse', port: 4201, path: '/5.1.5/remoteEntry.js' }).url, 'http://127.0.0.1:4201/5.1.5/remoteEntry.js');
  assert.throws(() => endpointFor({ audience: 'android-emulator', port: 4201 }), { code: 'ENDPOINT_AUDIENCE_INVALID' });
  assert.equal(endpointFor({ audience: 'physical-device', port: 8100, lanAddress: '192.168.0.20' }).kind, 'lan');
  assert.throws(() => endpointFor({ audience: 'physical-device', port: 8100, lanAddress: '8.8.8.8' }), { code: 'ENDPOINT_LAN_UNAVAILABLE' });
  assert.throws(() => endpointFor({ audience: 'tv', port: 1 }), { code: 'ENDPOINT_AUDIENCE_INVALID' });
  const interfaces = { lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], utun4: [{ family: 'IPv4', internal: false, address: '100.64.1.2' }], en0: [{ family: 'IPv4', internal: false, address: '192.168.1.7' }] };
  assert.equal(lanAddress(interfaces), '192.168.1.7');
  assert.equal(resolveEndpoint({ audience: 'physical-device', port: 8100, interfaces }).url, 'http://192.168.1.7:8100/');
  assert.equal(isRunnerEndpointUrl('http://127.0.0.1:8100/'), true);
  assert.equal(isRunnerEndpointUrl('http://10.1.2.3:8100/'), true, 'a rede privada continua valendo');
  assert.equal(isRunnerEndpointUrl('https://cdn.example.com/'), false);
  assert.equal(isRunnerEndpointUrl('http://user:x@127.0.0.1:1/'), false);
});


test('o nome sslip.io só vale quando carrega um IPv6, nunca um IPv4 público', () => {
  const ok = host => endpointFor({ audience: 'physical-device', port: 14200, lanAddress: host }).host;
  assert.equal(ok('2804-14d-5c20-5e88-8a2-c128-5992-a512.sslip.io'), '2804-14d-5c20-5e88-8a2-c128-5992-a512.sslip.io');
  assert.equal(ok('2804-14d--1.sslip.io'), '2804-14d--1.sslip.io');
  for (const host of ['1-2-3-4.sslip.io', 'a-.sslip.io', '8-8-8-8.sslip.io', 'exemplo.com'])
    assert.throws(() => endpointFor({ audience: 'physical-device', port: 14200, lanAddress: host }), { code: 'ENDPOINT_LAN_UNAVAILABLE' });
});
