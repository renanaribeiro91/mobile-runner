import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { readUserNpmrc, resolveRegistryUrl, tokenKeyFor, registryAuthStatus } from '../../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.mjs';
import { FALLBACK_REGISTRY_URL } from '../../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.constants.mjs';

test('registry vem do npm do usuário e cai no fallback único quando ausente', async t => {
  const home = await fixture(t);
  await writeFile(path.join(home, '.npmrc'), 'registry=https://reg.example.test/repo/\nlegacy-peer-deps=true\n');
  const npmrc = await readUserNpmrc({ home, env: {} });
  assert.equal(resolveRegistryUrl({ npmrc, env: {} }), 'https://reg.example.test/repo/');
  assert.equal(resolveRegistryUrl({ npmrc: {}, env: {} }), FALLBACK_REGISTRY_URL);
  assert.equal(resolveRegistryUrl({ npmrc, env: { npm_config_registry: 'https://env.example.test/r' } }), 'https://env.example.test/r/');
  assert.throws(() => resolveRegistryUrl({ npmrc: { registry: 'http://insecure.example.test/' }, env: {} }));
  assert.throws(() => resolveRegistryUrl({ npmrc: { registry: 'https://example.test/?token=SENTINEL' }, env: {} }), /invalid registry URL/);
  assert.throws(() => registryAuthStatus('https://user:SENTINEL@example.test/', {}), /invalid registry URL/);
});

test('token ausente gera ação de login sem expor valor', () => {
  const registry = 'https://reg.example.test/repo/';
  assert.equal(tokenKeyFor(registry), '//reg.example.test/repo/:_authToken');
  const missing = registryAuthStatus(registry, {});
  assert.equal(missing.status, 'missing');
  assert.doesNotMatch(missing.message, /npm login|--auth-type/);
  const secret = 'FAKE-TOKEN-SENTINEL-123';
  const ok = registryAuthStatus(registry, { '//reg.example.test/repo/:_authToken': secret });
  assert.equal(ok.status, 'ok');
  assert.equal(JSON.stringify(ok).includes(secret), false);
});
