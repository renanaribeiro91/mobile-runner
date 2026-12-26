import test from 'node:test';
import assert from 'node:assert/strict';
import { createLinkedProjects } from '../../../../../../../src/contexts/sessions/application/run/web/linked-projects.mjs';
import { fixture } from '../../../../../../support/core/helpers.mjs';

test('parar enquanto o projeto ligado ainda está sendo planejado não espera ele ficar pronto', { timeout: 5000 }, async t => {
  let planned;
  const asked = new Promise(resolve => {
    planned = () => new Promise(launched => resolve(() => launched({ id: 'provider', ready: new Promise(() => {}) })));
  });
  const { linkProviders } = createLinkedProjects({ launchLinked: () => planned(), phase: async () => {}, persist: async () => {}, persistExtra: async () => {}, root: await fixture(t), sessions: new Map() });
  const controller = new AbortController();
  const entry = { controller, state: {} };
  const linking = linkProviders(entry, [{ repository: { id: 'mfe', manifest: { displayName: 'MFE' } }, version: { sourceMode: 'local' }, web: { environment: 'dsv', variant: '' } }]);
  const launch = await asked;
  controller.abort();
  launch();
  await assert.rejects(linking, { name: 'AbortError' });
});
