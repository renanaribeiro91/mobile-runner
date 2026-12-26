import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir, rename, symlink, link } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dependencyKey } from '../../../../../../src/contexts/source/infrastructure/dependencies/key/dependency-key.mjs';

test('chave de dependências é estável e reflete os insumos e a ausência de lock', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), '{"name":"fixture"}');
  const get = async (npmrc, node = '22.0.0') => { await writeFile(path.join(root, '.npmrc'), npmrc); return dependencyKey(root, node, 'https://registry.example/'); };
  const first = await get('b=true\na=false\n//registry.example/:_authToken=one\n');
  assert(first.lockfileAbsent); assert.equal(first.key, (await get('a=false\nb=true\n//registry.example/:_authToken=two\n')).key);
  assert.notEqual(first.key, (await get('a=true\nb=true\n')).key);
  await writeFile(path.join(root, 'package-lock.json'), '{}');
  const withLock = await get('b=true\na=false\n');
  assert.equal(withLock.lockfileAbsent, false); assert.notEqual(first.key, withLock.key);
  assert.notEqual(withLock.key, (await get('a=false\nb=true\n', '24.0.0')).key);
});

test('chave file: inclui caminhos e conteúdo ordenado, mesmo com lock ausente', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-local-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const local = path.join(root, '__mocks__/@idwall');
  await mkdir(local, { recursive: true });
  await writeFile(path.join(root, 'package.json'), '{"dependencies":{"@idwall/sdk-capacitor":"file:__mocks__/@idwall"}}');
  await writeFile(path.join(local, 'package.json'), '{"name":"@idwall/sdk-capacitor"}');
  const file = path.join(local, 'index.js'); await writeFile(file, 'original');
  const key = async () => (await dependencyKey(root, '24.0.0', 'https://registry.example/', {})).key;
  const initial = await key();
  assert.equal(initial, await key());
  await writeFile(file, 'modified');
  const modified = await key(); assert.notEqual(initial, modified);
  await writeFile(path.join(local, 'extra.js'), 'extra');
  const added = await key(); assert.notEqual(modified, added);
  await rename(path.join(local, 'extra.js'), path.join(local, 'renamed.js'));
  assert.notEqual(added, await key());
});

test('dependencyKey rejeita file: fora do workspace e links para arquivos externos', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-unsafe-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const local = path.join(root, 'mock'); await mkdir(local);
  const manifest = path.join(root, 'package.json');
  const key = () => dependencyKey(root, '24.0.0', 'https://registry.example/', {});
  await writeFile(manifest, '{"dependencies":{"mock":"file:../outside"}}');
  await assert.rejects(key(), { code: 'PATH_ESCAPE' });
  await writeFile(manifest, '{"dependencies":{"mock":"file:mock"}}');
  const outside = path.join(root, 'outside'); await writeFile(outside, 'content');
  await symlink(outside, path.join(local, 'symlink'));
  await assert.rejects(key(), { code: 'PATH_ESCAPE' });
  await rm(path.join(local, 'symlink'));
  await link(outside, path.join(local, 'hardlink'));
  await assert.rejects(key(), { code: 'PATH_ESCAPE' });
});

test('lockfile não pode redirecionar file: para fora do snapshot', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-lock-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'mock'));
  await writeFile(path.join(root, 'package.json'), '{"dependencies":{"mock":"file:mock"}}');
  const lock = path.join(root, 'package-lock.json');
  await writeFile(lock, JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/mock': { resolved: 'file:mock' } } }));
  const key = () => dependencyKey(root, '24.0.0', 'https://registry.example/', {});
  await key();
  await writeFile(lock, JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/mock': { resolved: 'file:../outside' } } }));
  await assert.rejects(key(), { code: 'PATH_ESCAPE' });
});

test('overrides file: internos integram a chave e escapes falham fechado', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-override-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const local = path.join(root, 'mock'); await mkdir(local);
  const manifest = path.join(root, 'package.json');
  const key = async () => (await dependencyKey(root, '24.0.0', 'https://registry.example/', {})).key;
  await writeFile(manifest, JSON.stringify({ overrides: { example: { '.': 'file:./mock' } } }));
  await writeFile(path.join(local, 'index.js'), 'v1');
  const before = await key();
  await writeFile(path.join(local, 'index.js'), 'v2');
  assert.notEqual(before, await key());
  await writeFile(manifest, JSON.stringify({ overrides: { example: 'file:mock/../mock' } }));
  await assert.rejects(key(), { code: 'PATH_ESCAPE' });
  await writeFile(manifest, JSON.stringify({ overrides: { example: 'file:../outside' } }));
  await assert.rejects(key(), { code: 'PATH_ESCAPE' });
});

test('file: arquivo compactado não é extraído no cache sem validação', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-tar-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), '{"dependencies":{"mock":"file:mock.tgz"}}');
  await writeFile(path.join(root, 'mock.tgz'), 'archive');
  await assert.rejects(dependencyKey(root, '24.0.0', 'https://registry.example/', {}), { code: 'PATH_ESCAPE' });
});

test('chave de dependências ignora scripts que não rodam na instalação', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-key-scripts-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const key = async pkg => { await writeFile(path.join(root, 'package.json'), JSON.stringify(pkg)); return (await dependencyKey(root, '24.0.0', 'https://registry.example/', {})).key; };
  const base = { name: 'app', dependencies: { a: '1.0.0' }, scripts: { start: 'ng serve', postinstall: 'node patch.js' } };
  const initial = await key(base);
  assert.equal(await key({ ...base, scripts: { ...base.scripts, start: 'ng serve --port 4300', 'start:local': 'ng serve' } }), initial);
  assert.equal(await key({ ...base, description: 'outra' }), initial);
  assert.notEqual(await key({ ...base, scripts: { ...base.scripts, postinstall: 'node outro.js' } }), initial);
  assert.notEqual(await key({ ...base, dependencies: { a: '1.0.1' } }), initial);
  assert.notEqual(await key({ ...base, overrides: { a: '1.0.2' } }), initial);
});
