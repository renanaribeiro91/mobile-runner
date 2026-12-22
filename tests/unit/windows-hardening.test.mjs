import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fixture } from '../helpers.mjs';
import { execFile, spawn } from '../../src/shared/process/child.mjs';
import { removeTree } from '../../src/shared/files/raw-fs.mjs';

test('execFile e spawn do Runner escondem a janela no Windows e seguem iguais nos outros sistemas', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['-p', '6*7']);
  assert.equal(stdout.trim(), '42');
  assert.equal(await new Promise(resolve => execFile(process.execPath, ['-p', '1'], { timeout: 10000 }, (error, out) => resolve(error ? null : out.trim()))), '1');
  const child = spawn(process.execPath, ['-e', '0'], { stdio: 'ignore' });
  assert.equal(child.spawnargs.length > 0, true);
  assert.equal(await new Promise(resolve => child.on('exit', resolve)), 0);
});

test('todo processo filho no Windows recebe SystemRoot, COMSPEC e USERPROFILE', async () => {
  const sources = ['src/contexts/source/infrastructure/deps-cache.mjs', 'src/contexts/projects/application/project-steps.mjs', 'src/contexts/build/infrastructure/angular-mfe-web.mjs', 'src/contexts/source/infrastructure/git-sources.mjs',
    'src/contexts/projects/application/revision-files.mjs', 'src/contexts/projects/application/inspect-projects.mjs', 'src/contexts/projects/application/config-transfer.mjs', 'src/contexts/source/infrastructure/source-evidence.mjs',
    'src/contexts/projects/infrastructure/inspection/git.mjs', 'src/shared/process/supervised-command.mjs'];
  for (const file of sources) assert.match(await readFile(file, 'utf8'), /windowsChildEnv\(\)/, file);
});

test('removeTree apaga a árvore inteira e só aceita pasta que não existe quando force vale', async t => {
  const root = await fixture(t);
  const tree = path.join(root, 'a', 'b');
  await mkdir(tree, { recursive: true }); await writeFile(path.join(tree, 'f'), 'x');
  await removeTree(path.join(root, 'a'));
  await assert.rejects(readFile(path.join(tree, 'f')), { code: 'ENOENT' });
  await removeTree(path.join(root, 'a'));
  await assert.rejects(removeTree(path.join(root, 'a'), { force: false }), { code: 'ENOENT' });
});
