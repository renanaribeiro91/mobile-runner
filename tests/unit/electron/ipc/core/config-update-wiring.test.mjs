import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { channels } from '../../../../../electron/ipc/channels/ipc-channels.mjs';
import { validators } from '../../../../../electron/ipc/validation/ipc-schemas.mjs';

// realpath: macOS tmpdir is a symlink and the runner lock rejects symlinked data dirs.
const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-config-wiring-')));
const previousDataDir = process.env.MR_DATA_DIR;
process.env.MR_DATA_DIR = path.join(root, 'data');
const { parseArguments } = await import('../../../../../src/entrypoints/cli/arguments/arguments.mjs');
const { execute } = await import('../../../../../src/entrypoints/cli/execution/execute.mjs');
if (previousDataDir === undefined) delete process.env.MR_DATA_DIR;
else process.env.MR_DATA_DIR = previousDataDir;
after(() => rm(root, { recursive: true, force: true }));

test('config export and import arguments are parsed and scoped', () => {
  assert.equal(parseArguments(['config', 'export']).command, 'config.export');
  const exported = parseArguments(['config', 'export', '--path', 'out.json']);
  assert.equal(exported.options.path, 'out.json');
  const imported = parseArguments(['config', 'import', '--path', 'in.json', '--yes', '--checkout', 'one=/one', '--checkout', 'two=/two']);
  assert.equal(imported.command, 'config.import');
  assert.equal(imported.options.path, 'in.json');
  assert.equal(imported.options.yes, true);
  assert.deepEqual(imported.options.checkout, ['one=/one', 'two=/two']);
  assert.equal(parseArguments(['config', 'import', '--path', 'in.json']).options.yes, undefined);
  for (const args of [
    ['config', 'export', '--checkout', 'one=/one'],
    ['doctor', '--checkout', 'one=/one'],
    ['config', 'export', '--unknown'],
    ['config', 'import', '--path', 'in.json', '--unknown'],
    ['config', 'export', '--yes'],
  ]) assert.throws(() => parseArguments(args), { code: 'ARGUMENT_INVALID' });
});

const exportedPath = path.join(root, 'export.json');
test('config.export writes a valid document', async () => {
  const result = await execute('config.export', { path: exportedPath });
  assert.deepEqual(result, { exported: true, path: exportedPath, projects: 0 });
  const document = JSON.parse(await readFile(exportedPath, 'utf8'));
  assert.equal(document.kind, 'mobile-runner-config');
  assert.deepEqual(document.projects, []);
  assert.equal((await execute('config.export', {})).kind, document.kind);
});

test('config.import returns a plan without applying it', async () => {
  assert.deepEqual(await execute('config.import', { path: exportedPath }), { projects: [], conflicts: [] });
});

test('config.import --yes on empty data applies no changes', async t => {
  try {
    assert.deepEqual(await execute('config.import', { path: exportedPath, yes: true }), { applied: false, projects: [] });
  } catch (error) {
    if (error.code !== 'RUNNER_BUSY') throw error;
    const probe = process.platform === 'darwin' && spawnSync('/bin/ps', ['-p', String(process.pid), '-o', 'lstart=']);
    if (!probe || !['EPERM', 'EACCES'].includes(probe.error?.code)) throw error;
    t.skip(`RUNNER_BUSY: sandbox blocks ps (${probe.error.code})`);
  }
});

test('config.import rejects malformed JSON and malformed checkout', async () => {
  const malformed = path.join(root, 'malformed.json');
  await writeFile(malformed, '{');
  await assert.rejects(execute('config.import', { path: malformed }), { code: 'CONFIG_INVALID' });
  for (const checkout of ['bad', '=dir', 'id=']) {
    await assert.rejects(execute('config.import', { path: exportedPath, yes: true, checkout: [checkout] }), { code: 'ARGUMENT_INVALID' });
  }
});

test('update IPC channels are registered', () => {
  for (const channel of ['update.check', 'update.prepare', 'update.apply']) {
    assert.ok(channels.includes(channel), channel);
  }
  assert.equal(channels.includes('update.rollback'), false, 'sem volta de versão: a atualização apaga a anterior');
});

test('update.prepare IPC payload requires a numeric three-part version', () => {
  const validate = validators['update.prepare'];
  assert.equal(validate({ version: '1.23.456' }), true);
  for (const payload of [{}, { version: 'v1.2.3' }, { version: '1.2' }, { version: '1.2.3-beta' }, { version: '1.2.3', extra: true }]) {
    assert.equal(validate(payload), false);
  }
});
