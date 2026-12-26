import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { acquireRunnerLock } from '../../../../src/shared/files/locks/runner-lock.mjs';
import { migrateDataDir } from '../../../../src/contexts/housekeeping/infrastructure/data-migrations.mjs';
import { backupConfiguration } from '../../../../src/contexts/settings/infrastructure/preferences/config-backup.mjs';

async function put(root, name, contents) {
  const file = path.join(root, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
}

async function setup(t) {
  const root = await fixture(t);
  for (const [name, value] of Object.entries({
    'settings.json': 'settings', 'catalog.json': 'catalog',
    'projects/one/manifest.json': 'manifest', 'projects/one/config.json': 'config',
    'build-cache/keep': 'cache',
  })) await put(root, name, value);
  return root;
}

test('backup completo, privado, retenção e migração idempotente', async t => {
  const root = await setup(t);
  const next = await migrateDataDir(root, { targetSchema: 2, version: 'test', migrate1to2: files => ({ ...files, 'settings.json': 'new' }) });
  assert.equal(next.schemaVersion, 2);
  assert.equal(next.appVersion, 'test');
  assert(!Number.isNaN(Date.parse(next.migratedAt)));
  const [backup] = await readdir(path.join(root, 'backups'));
  for (const [name, value] of Object.entries({ 'settings.json': 'settings', 'catalog.json': 'catalog', 'projects/one/manifest.json': 'manifest', 'projects/one/config.json': 'config' })) {
    const file = path.join(root, 'backups', backup, name);
    assert.equal(await readFile(file, 'utf8'), value);
    if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);
  }
  if (process.platform !== 'win32') assert.equal((await stat(path.join(root, 'backups', backup))).mode & 0o777, 0o700);
  assert.equal(await readFile(path.join(root, 'build-cache/keep'), 'utf8'), 'cache');
  assert.deepEqual(await migrateDataDir(root, { targetSchema: 2, migrate1to2: () => { throw Error('must not run'); } }), next);
  for (let i = 0; i < 6; i++) await backupConfiguration(root, 2);
  assert.equal((await readdir(path.join(root, 'backups'))).length, 5);
});

test('falha após escrita restaura dados e preserva cache', async t => {
  const root = await setup(t);
  // settings.json is written first; the config that follows cannot be written, so everything must roll back.
  await assert.rejects(migrateDataDir(root, { targetSchema: 2, migrate1to2: files => ({ ...files, 'settings.json': 'changed', 'projects/one/config.json': 42 }) }), { code: 'DATA_MIGRATION_FAILED' });
  assert.equal(await readFile(path.join(root, 'settings.json'), 'utf8'), 'settings');
  assert.equal(await readFile(path.join(root, 'projects/one/config.json'), 'utf8'), 'config');
  assert.equal(await readFile(path.join(root, 'build-cache/keep'), 'utf8'), 'cache');
  await assert.rejects(stat(path.join(root, 'data-version.json')), { code: 'ENOENT' });
  assert.equal((await readdir(path.join(root, 'backups'))).length, 1);
});

test('downgrade não altera nenhum arquivo nem cria lock ou backup', async t => {
  const root = await setup(t);
  await put(root, 'data-version.json', '{"schemaVersion":3}');
  const before = await readdir(root);
  await assert.rejects(migrateDataDir(root), { code: 'DATA_NEWER_THAN_APP' });
  assert.deepEqual(await readdir(root), before);
  assert.equal(await readFile(path.join(root, 'data-version.json'), 'utf8'), '{"schemaVersion":3}');
});

test('callback não pode escrever cache ou escapar da área permitida', async t => {
  const root = await setup(t);
  for (const name of ['build-cache/keep', 'projects/one/../../settings.json']) {
    await assert.rejects(migrateDataDir(root, { targetSchema: 2, migrate1to2: files => ({ ...files, [name]: 'alterado' }) }), { code: 'DATA_MIGRATION_FAILED' });
  }
  assert.equal(await readFile(path.join(root, 'build-cache/keep'), 'utf8'), 'cache');
  assert.equal(await readFile(path.join(root, 'settings.json'), 'utf8'), 'settings');
});

test('links em configuração são rejeitados sem atingir destino', async t => {
  const root = await setup(t);
  await mkdir(path.join(root, 'projects/two'), { recursive: true });
  await symlink(path.join(root, 'build-cache/keep'), path.join(root, 'projects/two/manifest.json'));
  await assert.rejects(migrateDataDir(root, { targetSchema: 2, migrate1to2: files => files }), { code: 'DATA_MIGRATION_FAILED' });
  assert.equal(await readFile(path.join(root, 'build-cache/keep'), 'utf8'), 'cache');
});

test('lock serializa backup e migração', async t => {
  const root = await setup(t);
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const migration = migrateDataDir(root, { targetSchema: 2, migrate1to2: async files => { entered(); await gate; return files; } });
  await ready;
  try { await assert.rejects(backupConfiguration(root, 1), { code: 'RUNNER_BUSY' }); }
  finally { release(); await migration; }
});


test('produção usa esquema 1 e lease existente permanece ativo', async t => {
  const root = await setup(t);
  const initial = await migrateDataDir(root);
  assert.equal(initial.schemaVersion, 1);
  assert.equal(typeof initial.appVersion, 'string');
  assert(!Number.isNaN(Date.parse(initial.migratedAt)));
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'data-version.json'), 'utf8')), initial);
  const backups = await readdir(path.join(root, 'backups'));
  assert.equal(backups.length, 1);
  assert.equal(await readFile(path.join(root, 'backups', backups[0], 'settings.json'), 'utf8'), 'settings');
  assert.equal(await readFile(path.join(root, 'settings.json'), 'utf8'), 'settings');
  assert.deepEqual(await migrateDataDir(root), initial);
  assert.deepEqual(await readdir(path.join(root, 'backups')), backups);
  const lock = await acquireRunnerLock(root);
  try {
    await backupConfiguration(root, 1, { lock });
    const result = await migrateDataDir(root, { targetSchema: 2, migrate1to2: files => files, lock });
    assert.equal(result.schemaVersion, 2);
    await assert.rejects(acquireRunnerLock(root), { code: 'RUNNER_BUSY' });
  } finally { await lock.release(); }
});
