import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { shareIdenticalFiles } from '../../../../../src/contexts/source/infrastructure/files/share-identical-files.mjs';

const OLD = new Date(Date.now() - 3600_000);
async function caches(files) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'runner-share-'));
  const roots = [];
  for (const [name, content] of Object.entries(files)) {
    const root = path.join(base, name); roots.push(root);
    for (const [relative, bytes] of Object.entries(content)) {
      const file = path.join(root, relative); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes); await utimes(file, OLD, OLD);
    }
  }
  return { base, roots };
}
const big = letter => letter.repeat(20 * 1024);

test('arquivos iguais em caches diferentes são compartilhados; diferentes, pequenos e do cache mais antigo ficam como estão', async () => {
  const { base, roots } = await caches({
    a: { 'node_modules/x/index.js': big('a'), 'node_modules/x/other.js': big('b'), 'node_modules/x/tiny.js': 'a' },
    b: { 'node_modules/x/index.js': big('a'), 'node_modules/x/other.js': big('c'), 'node_modules/x/tiny.js': 'a' },
  });
  const cloned = [];
  const result = await shareIdenticalFiles(roots, { cloning: async () => true, clone: async (sources, to) => { for (const from of sources) { cloned.push(path.relative(base, from)); await copyFile(from, path.join(to, path.basename(from))); } } });
  assert.deepEqual(cloned, [path.join('a', 'node_modules/x/index.js')]);
  assert.equal(result.files, 1); assert.equal(result.bytes, 20 * 1024); assert.equal(result.finished, true);
  assert.equal(await readFile(path.join(roots[1], 'node_modules/x/other.js'), 'utf8'), big('c'));
  assert.ok(await stat(path.join(roots[1], '.files-shared')));
  assert.deepEqual((await shareIdenticalFiles(roots, { cloning: async () => true, clone: async () => assert.fail('já feito') })).files, 0);
  await rm(base, { recursive: true, force: true });
});

test('disco que não clona encerra a passada sem tocar em nada e sem marcar o cache como feito', async () => {
  const { base, roots } = await caches({ a: { 'p/f.bin': big('z') }, b: { 'p/f.bin': big('z') } });
  const result = await shareIdenticalFiles(roots, { cloning: async () => true, clone: async () => { throw Object.assign(new Error(), { code: 'ENOTSUP' }); } });
  assert.deepEqual([result.supported, result.files], [false, 0]);
  assert.equal(await readFile(path.join(roots[1], 'p/f.bin'), 'utf8'), big('z'));
  await assert.rejects(stat(path.join(roots[1], '.files-shared')));
  await rm(base, { recursive: true, force: true });
});

test('arquivo mexido há pouco tempo não é trocado', async () => {
  const { base, roots } = await caches({ a: { 'p/f.bin': big('z') }, b: { 'p/f.bin': big('z') } });
  await utimes(path.join(roots[1], 'p/f.bin'), new Date(), new Date());
  const result = await shareIdenticalFiles(roots, { cloning: async () => true, clone: async () => assert.fail('recente') });
  assert.equal(result.files, 0);
  await rm(base, { recursive: true, force: true });
});

test('disco sem clonagem: nada é tocado e a passada diz que não há como compartilhar', async () => {
  const { base, roots } = await caches({ a: { 'p/f.bin': big('z') }, b: { 'p/f.bin': big('z') } });
  const result = await shareIdenticalFiles(roots, { cloning: async () => false, clone: async () => assert.fail('sem clone') });
  assert.deepEqual([result.supported, result.files], [false, 0]);
  await rm(base, { recursive: true, force: true });
});
