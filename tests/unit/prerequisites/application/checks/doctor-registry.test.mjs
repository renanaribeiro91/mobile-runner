import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';

test('doctor informa uma única verificação de credencial sem expor o token', async t => {
  const root = await fixture(t);
  const npmrc = path.join(root, 'npmrc');
  const registry = 'https://registry.example.test/repo/';
  const command = "import('./src/contexts/prerequisites/application/checks/doctor.mjs').then(async m => console.log(JSON.stringify((await m.doctorHost()).filter(x => x.id === 'registry'))))";
  const env = { ...process.env, NPM_CONFIG_USERCONFIG: npmrc, npm_config_registry: registry, MR_DATA_DIR: root, HOME: root, SHELL: '/bin/sh' };
  for (const config of ['', '//registry.example.test/repo/:_authToken=SENTINEL_TOKEN\n']) {
    await writeFile(npmrc, config);
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', command], { env, timeout: 60000 });
    assert(!stdout.includes('SENTINEL_TOKEN'));
    const checks = JSON.parse(stdout);
    assert.equal(checks.length, 1);
    // Without a credential the user must act; with one, the plan of each project tests the connection.
    assert.equal(checks[0].status, config ? 'ok' : 'warn');
    if (!config) {
      assert.equal(checks[0].code, undefined);
      assert.equal(checks[0].optional, undefined, 'endereço privado sem token pede atenção');
      assert.match(checks[0].action, /informe o token/);
      assert.doesNotMatch(`${checks[0].message} ${checks[0].action}`, /npm|registro/i);
    }
  }
  await writeFile(npmrc, '');
  const open = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', command], { env: { ...env, npm_config_registry: 'https://registry.npmjs.org/' }, timeout: 60000 });
  assert.equal(JSON.parse(open.stdout)[0].optional, true, 'quem só baixa do npm público não deve token nenhum');
  const vault = "import('./src/contexts/prerequisites/application/checks/doctor.mjs').then(async m => console.log(JSON.stringify((await m.doctorHost({ secretBridge: { get: async (scope, key) => scope === 'registry/default' && key === 'TOKEN' ? 'SENTINEL_TOKEN' : undefined } })).filter(x => x.id === 'registry'))))";
  const saved = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', vault], { env, timeout: 60000 });
  assert(!saved.stdout.includes('SENTINEL_TOKEN'));
  assert.equal(JSON.parse(saved.stdout)[0].status, 'ok', 'o token salvo em Ajustes conta como token, igual ao do ~/.npmrc');
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', command], {
    env: { ...env, npm_config_registry: 'https://registry.example.test/?token=SENTINEL_TOKEN' }, timeout: 60000,
  });
  assert(!stdout.includes('SENTINEL_TOKEN'));
  assert.equal(JSON.parse(stdout)[0].code, 'CONFIG_INVALID');
});
