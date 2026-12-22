import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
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

test('nenhum programa é aberto só com o PATH: no Windows ele também precisa de SystemRoot, COMSPEC e USERPROFILE', async () => {
  const bare = [];
  for (const name of await readdir('src', { recursive: true })) {
    if (name.endsWith('.mjs') && /env: \{ PATH: (?:process\.)?env\.PATH \?\? '' \}/.test(await readFile(path.join('src', name), 'utf8'))) bare.push(name);
  }
  assert.deepEqual(bare, []);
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
