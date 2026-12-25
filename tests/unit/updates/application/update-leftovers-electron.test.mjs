import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const electron = require('electron');
const { createPackage } = require('@electron/asar');
const updates = pathToFileURL(path.resolve(import.meta.dirname, '../../../../src/contexts/updates/application/updates.mjs')).href;

const bundle = async (root, name) => {
  const resources = path.join(root, 'previous', name, 'Contents', 'Resources');
  await mkdir(resources, { recursive: true });
  await createPackage(path.join(root, 'source'), path.join(resources, 'app.asar'));
};

test('dentro do Electron a limpeza apaga a versão antiga inteira, app.asar incluído, e a cópia que versões antigas guardavam', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-asar-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'source'), { recursive: true });
  await writeFile(path.join(root, 'source', 'package.json'), '{"name":"app"}');
  await writeFile(path.join(root, 'install.json'), JSON.stringify({ appPath: '/Applications/Mobile Runner.app', installedVersion: '0.2.0' }));
  await bundle(root, 'Mobile Runner.app.discard-1');
  await bundle(root, 'Mobile Runner.app');
  const script = `const { sweepPrevious } = await import(${JSON.stringify(updates)}); console.log(JSON.stringify(await sweepPrevious({ root: ${JSON.stringify(root)} })));`;
  const { stdout } = await promisify(execFile)(electron, ['--input-type=module', '-e', script], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 60000 });
  assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1)).left, []);
  assert.deepEqual(await readdir(path.join(root, 'previous')), []);
});
