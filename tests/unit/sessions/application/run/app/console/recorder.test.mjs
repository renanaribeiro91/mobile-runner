import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { createRecorder } from '../../../../../../../src/contexts/sessions/application/run/app/console/recorder.mjs';
import { summarizeLogs } from '../../../../../../../src/contexts/observation/application/logs/log-query.mjs';
import { sessionLogStore } from '../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs';

const loaded = { kind: 'location', url: 'http://192.168.0.10:14200/', secure: true, loaded: true };
const route = { ...loaded, url: 'http://192.168.0.10:14200/inicio', loaded: false };

async function recording(t, page) {
  const root = await fixture(t);
  const entry = { id: 's', root, state: { state: 'RUNNING' }, appObserver: { page } };
  const { recordObserved } = createRecorder({ onLocation: () => {}, onStep: () => {}, root, routeHttpOptions: {}, sessions: new Map([['s', entry]]) });
  await recordObserved('s', [loaded, route], { viaRoute: true });
  return { entry, summary: summarizeLogs(await sessionLogStore({ sessionRoot: root, sessionId: 's', reader: true }).query({})) };
}

test('sem inspetor, como no iPhone físico, a página que abriu conta como carregada; a troca de rota não', async t => {
  const { entry, summary } = await recording(t, () => null);
  assert.equal(summary.navigations.count, 1);
  assert.equal(entry.pageUrl, route.url);
  assert.equal(entry.pageSecure, true);
});

test('com inspetor, quem conta a página é ele: o aviso do script não conta de novo', async t => {
  assert.equal((await recording(t, () => ({}))).summary.navigations.count, 0);
});
