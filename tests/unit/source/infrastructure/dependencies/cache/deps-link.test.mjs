import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

test('workspace resolve módulo no cache via link', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-deps-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const modules = path.join(root, 'deps/node_modules'); const workspace = path.join(root, 'workspace');
  await mkdir(path.join(modules, 'fake'), { recursive: true }); await mkdir(workspace);
  await writeFile(path.join(modules, 'fake/index.js'), 'module.exports = 42');
  await symlink(modules, path.join(workspace, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(execFileSync(process.execPath, ['-e', "process.stdout.write(String(require('fake')))"], { cwd: workspace, encoding: 'utf8' }).trim(), '42');
});
