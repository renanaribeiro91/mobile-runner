import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAdbDevices } from '../../src/infrastructure/native/android.mjs';
import { CdpObserver } from '../../src/infrastructure/observation/cdp.mjs';

test('native device presence is distinct from authorization/attachment', () => {
  const devices = parseAdbDevices('List of devices attached\nemulator-5554 device\nphone unauthorized\nother offline\n');
  assert.equal(devices[0].attached, true); assert.equal(devices[1].attached, false);
  assert.deepEqual(devices.map(device => device.state), ['device', 'unauthorized', 'offline']);
});
test('CDP absent and bounded capture never persist console or network payloads', async () => {
  const events = []; const observer = new CdpObserver({ logger: { emit: async event => events.push(event) }, maxRequests: 1 });
  assert.equal(observer.channel, 'NOT_ATTACHED');
  await assert.rejects(observer.attach('ws://external.example/target'), { code: 'CDP_ENDPOINT_INVALID' });
  await observer.receive(JSON.stringify({ method: 'Runtime.consoleAPICalled', params: { args: [{ value: 'PRIVATE_SENTINEL' }] } }));
  for (let i = 0; i < 2; i++) await observer.receive(JSON.stringify({ method: 'Network.requestWillBeSent', params: { requestId: `${i}`, timestamp: i, request: { method: 'GET', url: 'https://host/private?token=PRIVATE_SENTINEL', headers: { Authorization: 'PRIVATE_SENTINEL' } } } }));
  assert.equal(observer.requests.size, 1); assert.equal(observer.channel, 'OBSERVABILITY_DEGRADED');
  await observer.receive(JSON.stringify({ method: 'Network.loadingFailed', params: { requestId: '1', corsErrorStatus: { corsError: 'x' } } }));
  assert(events.some(e => e.eventCode === 'CORS_FAILURE')); assert(!JSON.stringify(events).includes('PRIVATE_SENTINEL'));
  assert.throws(() => observer.command('Runtime.evaluate'), { code: 'CDP_COMMAND_DENIED' });
  observer.close(); assert.equal(observer.requests.size, 0);
});
