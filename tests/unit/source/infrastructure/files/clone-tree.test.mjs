import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink, writeFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { cloneTree } from '../../../../../src/contexts/source/infrastructure/files/clone-tree.mjs';

test('a cópia da árvore é privada: escrever nela não muda a origem, e os links seguem links', async t => {
  const root = await fixture(t), source = path.join(root, 'src'), destination = path.join(root, 'dst');
  await mkdir(path.join(source, '@scope/pkg'), { recursive: true });
  await writeFile(path.join(source, 'a.js'), 'um'); await writeFile(path.join(source, '@scope/pkg/b.js'), 'dois');
  await symlink('a.js', path.join(source, 'link.js'));
  await cloneTree(source, destination, { root });
  assert.deepEqual((await readdir(destination)).sort(), ['@scope', 'a.js', 'link.js']);
  assert.equal((await lstat(path.join(destination, 'link.js'))).isSymbolicLink(), true);
  await writeFile(path.join(destination, 'a.js'), 'mudou');
  assert.equal(await readFile(path.join(source, 'a.js'), 'utf8'), 'um');
  assert.equal(await readFile(path.join(destination, '@scope/pkg/b.js'), 'utf8'), 'dois');
});

test('origem que não existe devolve o erro real, não o do cp', async t => {
  const root = await fixture(t);
  await assert.rejects(cloneTree(path.join(root, 'nao-existe'), path.join(root, 'dst'), { root }), { code: 'ENOENT' });
});
