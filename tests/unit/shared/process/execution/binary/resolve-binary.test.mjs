import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { appleTool, resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('resolve executáveis por diretório e informa ausência', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-binary-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const executable = path.join(dir, 'example');
  await writeFile(executable, '');
  await chmod(executable, 0o755);
  assert.equal(await resolveBinary('example', { extraDirs: [dir], env: { PATH: '' } }), executable);
  const windowsExecutable = path.join(dir, 'example.EXE');
  await writeFile(windowsExecutable, '');
  assert.equal(await resolveBinary('example', { extraDirs: [dir], env: { PATH: '', PATHEXT: '.EXE' }, platform: 'win32' }), windowsExecutable);
  await assert.rejects(resolveBinary('missing', { env: { PATH: '' } }), { code: 'BINARY_NOT_FOUND', details: { name: 'missing' } });
});

test('no macOS o atalho /usr/bin/git dá lugar ao git das ferramentas da Apple em uso; sem elas o atalho fica', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'apple-git-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const developer = path.join(root, 'Developer'), real = path.join(developer, 'usr/bin/git'), selected = path.join(root, 'xcode_select_link');
  await mkdir(path.dirname(real), { recursive: true });
  await writeFile(real, '', { mode: 0o755 });
  await symlink(developer, selected);
  assert.equal(await appleTool('/usr/bin/git', { platform: 'darwin', env: {}, selected }), real);
  assert.equal(await appleTool('/usr/bin/git', { platform: 'darwin', env: { DEVELOPER_DIR: path.join(root, 'outro') }, selected }), '/usr/bin/git');
  assert.equal(await appleTool('/usr/bin/git', { platform: 'darwin', env: {}, selected: path.join(root, 'nenhum'), defaults: [path.join(root, 'sem-xcode'), developer] }), real);
  assert.equal(await appleTool('/usr/bin/git', { platform: 'darwin', env: {}, selected: path.join(root, 'nenhum'), defaults: [] }), '/usr/bin/git');
  assert.equal(await appleTool('/usr/bin/git', { platform: 'linux', env: {}, selected }), '/usr/bin/git');
  assert.equal(await appleTool('/opt/homebrew/bin/git', { platform: 'darwin', env: {}, selected }), '/opt/homebrew/bin/git');
});
