import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { execFile, spawn } from '../../../../../../src/shared/process/execution/child/child.mjs';
import { createRemoveTree, createRename, removeTree } from '../../../../../../src/shared/files/content/raw-fs.mjs';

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

test('Windows: trocar um arquivo que outro programa segura por um instante tenta de novo; outro erro, ou outro sistema, responde na hora', async () => {
  const held = (times, code = 'EPERM') => { let calls = 0; return { calls: () => calls, move: async () => { if (++calls <= times) throw Object.assign(new Error(code), { code }); } }; };
  const waits = [1, 1, 1];
  const brief = held(2, 'EBUSY');
  await createRename({ move: brief.move, platform: 'win32', waits })('a', 'b');
  assert.equal(brief.calls(), 3);
  const forever = held(Infinity);
  await assert.rejects(createRename({ move: forever.move, platform: 'win32', waits })('a', 'b'), { code: 'EPERM' });
  assert.equal(forever.calls(), 4);
  for (const [platform, code] of [['win32', 'ENOENT'], ['darwin', 'EPERM'], ['linux', 'EBUSY']]) {
    const once = held(1, code);
    await assert.rejects(createRename({ move: once.move, platform, waits })('a', 'b'), { code });
    assert.equal(once.calls(), 1);
  }
});

test('apagar uma pasta: o que passa sozinho é tentado de novo por inteiro; fora do Windows uma recusa é final', async () => {
  const run = async (platform, code, failures) => {
    let calls = 0;
    const remove = createRemoveTree({ platform, waits: [1, 1, 1], remove: async (_target, options) => { assert.equal(options.maxRetries, undefined); if (++calls <= failures) throw Object.assign(new Error(code), { code }); } });
    const failed = await remove('x').then(() => null, error => error.code);
    return [calls, failed];
  };
  assert.deepEqual(await run('win32', 'EPERM', 2), [3, null]);
  assert.deepEqual(await run('win32', 'EBUSY', 9), [4, 'EBUSY']);
  assert.deepEqual(await run('darwin', 'ENOTEMPTY', 1), [2, null]);
  assert.deepEqual(await run('darwin', 'EPERM', 9), [1, 'EPERM']);
});
