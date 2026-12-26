import test from 'node:test';
import assert from 'node:assert/strict';
import { exclusive } from '../../../../../../src/contexts/sessions/application/run/device/device-work.mjs';
import { createNativeRecovery } from '../../../../../../src/contexts/sessions/application/run/app/build/native-recovery.mjs';
import { createLiveReloadRoute } from '../../../../../../src/contexts/sessions/application/run/routing/host/live-reload-route.mjs';

const tick = ms => new Promise(resolve => setTimeout(resolve, ms));

test('no aparelho roda um trabalho por vez: o mesmo tipo entra no que já roda, outro tipo espera, e uma falha não prende a fila', async () => {
  const entry = {}, seen = [];
  const work = (name, fail) => async () => { seen.push(`${name}+`); await tick(5); seen.push(`${name}-`); if (fail) throw new Error(name); return name; };
  const first = exclusive(entry, 'network', work('rede', true));
  const joined = exclusive(entry, 'network', work('outra'));
  const second = exclusive(entry, 'restart', work('reinício'));
  assert.equal(joined, first);
  await assert.rejects(first, /rede/);
  assert.equal(await second, 'reinício');
  assert.deepEqual(seen, ['rede+', 'rede-', 'reinício+', 'reinício-']);
  assert.equal(entry.deviceWork, null);
});

const recovery = overrides => createNativeRecovery({ hostFor: async () => ({ kind: 'ipv6', host: 'b', bind: 'b' }), networkPollMs: 3, networkRecheckMs: 1, phase: async () => {}, closeRoutes: async () => {}, ...overrides });
const entryOf = extra => ({ state: { state: 'RUNNING', device: { id: 'iphone:a' } }, hostChoice: { kind: 'ipv6', host: 'a', bind: 'a' }, notes: [], noteReach(_severity, code) { this.notes.push(code); }, ...extra });

test('rede que muda com falha na primeira tentativa: avisa, tenta de novo e o app volta', async () => {
  let attempts = 0; const launched = [];
  const entry = entryOf({ rebindRoutes: async () => { if (++attempts === 1) throw new Error('porta ocupada'); return { url: 'novo' }; } });
  recovery().enableRecovery({ entry, live: { url: 'velho' }, intent: {} }, async live => { launched.push(live.url); });
  await tick(80); entry.stopHostWatch();
  assert.equal(attempts, 2);
  assert.deepEqual(entry.notes, ['DEVICE_HOST_RECOVERY_FAILED']);
  assert.deepEqual(launched, ['novo']);
});

test('sessão parada no meio da troca de rede: o que abriu depois da parada é fechado', async () => {
  let closed = 0;
  const entry = entryOf({ rebindRoutes: async () => { entry.stopRequested = true; return {}; } });
  recovery({ closeRoutes: async () => { closed += 1; } }).enableRecovery({ entry, live: {}, intent: {} }, async () => { throw new Error('parada'); });
  await tick(60); entry.stopHostWatch();
  assert.equal(closed, 1);
  assert.deepEqual(entry.notes, []);
});

test('a rota do Live Reload reabre com a mesma porta e o mesmo código mesmo depois de uma tentativa que falhou', async () => {
  const opened = []; let fail = false;
  const shareProxy = async options => { opened.push([options.port, options.token]); if (fail) throw new Error('sem rede'); return { url: `http://a:${options.port || 5555}/`, token: options.token ?? 'codigo', stop: async () => {} }; };
  const routes = { audience: 'physical-device', choice: { kind: 'ipv6', host: 'a', bind: 'a' }, peers: new Set(), hosts: new Set(), remoteUrls: [], bindOf: () => ({}), boundPort: proxy => Number(new URL(proxy.url).port), endpoint: (port, path) => ({ url: `http://a:${port}${path}` }) };
  const { startNativeLiveReload } = createLiveReloadRoute({ buildCache: { find: async () => null }, deviceRoute: async () => null, hostFor: async () => routes.choice, hostProfile: async () => ({}), moveBridges: async () => {}, openRoutes: async () => routes,
    routeExpired() {}, shareProxy, startHostServer: async () => ({ serving: null, port: 60000 }), watchDeviceReach: async () => {} });
  const entry = { nativeInputsFor: async () => ({ digest: 'd' }) };
  const first = await startNativeLiveReload(entry, { platform: 'ios' }, { physical: true }, {});
  fail = true; await assert.rejects(entry.rebindRoutes(routes.choice)); fail = false;
  const again = await entry.rebindRoutes(routes.choice);
  assert.equal(again.token, first.token);
  assert.equal(again.url, first.url);
  assert.deepEqual(opened.slice(1), [[5555, 'codigo'], [5555, 'codigo']]);
});
