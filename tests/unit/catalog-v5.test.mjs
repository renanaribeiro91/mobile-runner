import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { listRepositories, findRepository, addRepository, removeRepository, registerWorkingCopy, forSourceMode } from '../../src/application/catalog.mjs';
import { resolveBinary } from '../../src/infrastructure/process/resolve-binary.mjs';
import { fixture } from '../helpers.mjs';

async function appCheckout(root, name) {
  const checkout = path.join(root, name); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: `${name}-app`, scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: { configurations: { prod: {}, qa: {} } } } } } }));
  run('add', '.'); run('commit', '-m', 'fixture');
  return checkout;
}

async function withBrokenEntry(root) {
  const catalogFile = path.join(root, 'catalog.json');
  const catalog = JSON.parse(await readFile(catalogFile, 'utf8'));
  catalog.repositories.push({ id: 'local.stale-000000000000', checkoutPath: path.join(root, 'stale'), defaultBranch: 'HEAD', addedAt: '2026-10-30T00:00:00Z' });
  await writeFile(catalogFile, JSON.stringify(catalog));
}

test('cadastro sem manifesto não trava o catálogo: some das telas de uso e aparece marcado para remover', async t => {
  const root = await fixture(t);
  const good = await addRepository(await appCheckout(root, 'good'), root);
  await withBrokenEntry(root);
  assert.deepEqual((await listRepositories(root)).map(item => item.id), [good.id]);
  const all = await listRepositories(root, { withBroken: true });
  assert.deepEqual(all.map(item => item.id), [good.id, 'local.stale-000000000000']);
  assert.equal(all[0].problem, undefined);
  assert.equal(all[1].problem, 'REGISTRATION_INVALID');
  assert.equal(all[1].manifest, undefined);
});

test('findRepository separa cadastro inválido (REGISTRATION_INVALID) de id ausente (ADAPTER_NOT_INSTALLED)', async t => {
  const root = await fixture(t);
  const good = await addRepository(await appCheckout(root, 'good'), root);
  await withBrokenEntry(root);
  assert.equal((await findRepository(root, good.id)).id, good.id);
  await assert.rejects(findRepository(root, 'local.stale-000000000000'), { code: 'REGISTRATION_INVALID' });
  await assert.rejects(findRepository(root, 'local.stale-000000000000', { optional: true }), { code: 'REGISTRATION_INVALID' });
  await assert.rejects(findRepository(root, 'local.missing-000000000000'), { code: 'ADAPTER_NOT_INSTALLED' });
  assert.equal(await findRepository(root, 'local.missing-000000000000', { optional: true }), undefined);
});

test('remover o cadastro sem manifesto funciona e preserva os demais', async t => {
  const root = await fixture(t);
  const good = await addRepository(await appCheckout(root, 'good'), root);
  await withBrokenEntry(root);
  assert.equal((await removeRepository('local.stale-000000000000', root)).removed, true);
  assert.deepEqual((await listRepositories(root, { withBroken: true })).map(item => item.id), [good.id]);
});

test('cadastrar outro projeto continua funcionando com um cadastro sem manifesto presente', async t => {
  const root = await fixture(t);
  const first = await addRepository(await appCheckout(root, 'good'), root);
  await withBrokenEntry(root);
  const second = await addRepository(await appCheckout(root, 'other'), root);
  assert.deepEqual((await listRepositories(root, { withBroken: true })).map(item => item.id), [first.id, 'local.stale-000000000000', second.id]);
});

test('ambientes do contrato mantêm a ordem declarada; sem contrato, a ordem descoberta', async t => {
  const root = await fixture(t), checkout = path.join(root, 'order'); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'order-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: { configurations: { prod: {}, qa: {} } } } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { live: { web: { scripts: ['start'] } }, hml: { web: { scripts: ['start'] } }, dsv: { web: { scripts: ['start'] } } } }));
  run('add', '.'); run('commit', '-m', 'fixture');
  const entry = await addRepository(checkout, root);
  assert.deepEqual(Object.keys((await listRepositories(root))[0].manifest.stages), ['live', 'hml', 'dsv']);
  await removeRepository(entry.id, root);
  run('rm', '-q', '.mobile-runner.json'); run('commit', '-m', 'sem contrato');
  const bare = await addRepository(checkout, root);
  assert.deepEqual(Object.keys((await listRepositories(root))[0].manifest.stages), ['prod', 'qa']);
  await removeRepository(bare.id, root);
});

test('remover e recadastrar o mesmo checkout em commit novo começa limpo', async t => {
  const root = await fixture(t), checkout = path.join(root, 'again'); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'again-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } } } }));
  run('add', '.'); run('commit', '-m', 'um');
  const first = await addRepository(checkout, root);
  await removeRepository(first.id, root);
  assert.equal((await listRepositories(root)).length, 0);
  assert.deepEqual((await readdir(path.join(root, 'projects'))).sort(), ['.removidos']);
  assert.equal((await readdir(path.join(root, 'projects', '.removidos'))).length, 1);
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } }, hml: { web: { scripts: ['start'] } } } }));
  run('commit', '-am', 'dois');
  const second = await addRepository(checkout, root);
  assert.equal(second.id, first.id);
  assert.deepEqual(Object.keys((await listRepositories(root))[0].manifest.stages), ['dsv', 'hml']);
  await removeRepository(second.id, root);
});

test('quarto app Angular de raiz é cadastrado por SHA como contrato candidato', async t => {
  const root = await fixture(t), checkout = path.join(root, 'fourth'); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'fourth-angular-app', scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, '.nvmrc'), '24.22.1\n');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { production: {}, qa: {} }, variants: { primary: { environments: { production: { web: { scripts: ['start'] } } } }, secondary: { environments: { qa: { web: { scripts: ['start'] } } } } } }));
  run('add', '.'); run('commit', '-m', 'fixture');
  const entry = await addRepository(checkout, root);
  assert.match(entry.id, /^local\.fourth-angular-app-[a-f0-9]{12}$/);
  assert.deepEqual(await addRepository(checkout, root), { ...entry, manifest: (await listRepositories(root))[0].manifest });
  const [listed] = await listRepositories(root);
  assert.equal(listed.manifest.kind, 'app');
  assert.equal(listed.manifest.adapterId, 'angular-app-web');
  assert.deepEqual(listed.manifest.stages, { production: { angularConfiguration: null }, qa: { angularConfiguration: null } });
  assert.deepEqual(listed.manifest.variants, ['primary', 'secondary']);
  assert.deepEqual(listed.manifest.platforms, { web: {}, android: null, ios: null });
  assert.equal(listed.manifest.inspectedSha, execFileSync(git, ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
  const contract = JSON.parse(await readFile(path.join(root, 'projects', entry.id, 'config.json')));
  assert.equal(contract.status, 'AUDIT_CANDIDATE');
  assert.deepEqual(contract.fieldDefinitions, []);
  await removeRepository(entry.id, root);
  assert.equal((await addRepository(checkout, root)).id, entry.id);
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'projects', entry.id, 'config.json'))), contract);
  await removeRepository(entry.id, root);
  await writeFile(path.join(checkout, 'README.md'), 'new revision');
  run('add', 'README.md'); run('commit', '-m', 'new revision');
  const again = await addRepository(checkout, root);
  assert.equal(again.id, entry.id);
  assert.equal((await listRepositories(root))[0].manifest.inspectedSha, execFileSync(git, ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
});

test('working copy: id já registrado devolve REPOSITORY_ALREADY_REGISTERED e o clone vira a fonte sem tocar no checkout', async t => {
  const root = await fixture(t), checkout = path.join(root, 'checkout'); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init', '-b', 'develop'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  run('add', '.'); run('commit', '-m', 'fixture'); run('update-ref', 'refs/remotes/origin/develop', 'HEAD');
  const entry = await addRepository(checkout, root);
  assert.match(entry.id, /^local\.example-app-/);
  const copy = await registerWorkingCopy(entry.id, root, 'develop');
  assert.equal(copy.workingCopy, path.join(root, 'working-copies', entry.id));
  const [registered] = await listRepositories(root);
  assert.equal(forSourceMode(registered, 'local').checkoutPath, copy.workingCopy);
  assert.equal(forSourceMode(registered, 'ref').checkoutPath, checkout);
  assert.equal(registered.checkoutPath, checkout);
  assert.equal(execFileSync(git, ['-C', copy.workingCopy, 'branch', '--show-current'], { encoding: 'utf8' }).trim(), 'develop');
  assert.equal(execFileSync(git, ['-C', copy.workingCopy, 'remote', 'get-url', '--push', 'origin'], { encoding: 'utf8' }).trim(), 'working-copy-push-disabled');
  await assert.rejects(registerWorkingCopy(entry.id, root), { code: 'WORKING_COPY_ALREADY_REGISTERED' });
  await assert.rejects(addRepository(copy.workingCopy, root), { code: 'REPOSITORY_ALREADY_REGISTERED' });
  assert.equal((await removeRepository(entry.id, root)).removed, true);
});

async function nodeFixture(t, name, { pkg = {}, files = {}, contract }) {
  const root = await fixture(t), checkout = path.join(root, name); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name, scripts: { start: 'ng serve' }, ...pkg }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  for (const [file, content] of Object.entries(files)) await writeFile(path.join(checkout, file), content);
  if (contract) await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } } }, ...contract }));
  run('add', '.'); run('commit', '-m', 'fixture');
  return { root, checkout };
}

test('cadastro: "node" só no contrato conta como Node declarado; sem nenhuma declaração dá NODE_VERSION_UNDECLARED', async t => {
  const declared = await nodeFixture(t, 'declared-app', { contract: { node: '22' } });
  const entry = await addRepository(declared.checkout, declared.root);
  assert.match(entry.id, /^local\.declared-app-/);
  const undeclared = await nodeFixture(t, 'undeclared-app', { contract: {} });
  await assert.rejects(addRepository(undeclared.checkout, undeclared.root), { code: 'NODE_VERSION_UNDECLARED' });
  const nvmrc = await nodeFixture(t, 'nvmrc-app', { files: { '.nvmrc': '22\n' } });
  assert.ok(await addRepository(nvmrc.checkout, nvmrc.root));
});

test('cadastro: app sem alvos serve/build dá PROJECT_WEB_UNSUPPORTED e bun dá PACKAGE_LAYOUT_UNSUPPORTED com o gerenciador, enquanto yarn é aceito', async t => {
  const web = await nodeFixture(t, 'noweb-app', { files: { '.nvmrc': '22\n', 'angular.json': JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {} } } } }) } });
  await assert.rejects(addRepository(web.checkout, web.root), { code: 'PROJECT_WEB_UNSUPPORTED' });
  const bun = await nodeFixture(t, 'bun-app', { pkg: { packageManager: 'bun@1.1.0' }, files: { '.nvmrc': '22\n', 'bun.lock': '' } });
  await assert.rejects(addRepository(bun.checkout, bun.root), { code: 'PACKAGE_LAYOUT_UNSUPPORTED', details: { reason: 'o bun ainda não é suportado; use npm, yarn ou pnpm' } });
  const yarn = await nodeFixture(t, 'yarn-app', { pkg: { packageManager: 'yarn@4.0.0' }, files: { '.nvmrc': '22\n', 'yarn.lock': '' } });
  assert.ok(await addRepository(yarn.checkout, yarn.root));
});

test('cadastro leva legacy-peer-deps do .npmrc do projeto para o manifesto', async t => {
  const root = await fixture(t), checkout = path.join(root, 'npmrc'); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'npmrc-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } } } }));
  await writeFile(path.join(checkout, '.npmrc'), 'registry=https://example.invalid/npm/\nlegacy-peer-deps=true\n');
  run('add', '.'); run('commit', '-m', 'com npmrc');
  const entry = await addRepository(checkout, root);
  assert.deepEqual((await listRepositories(root))[0].manifest.npmConfig, { 'legacy-peer-deps': true });
  await removeRepository(entry.id, root);
  await writeFile(path.join(checkout, '.npmrc'), 'registry=https://example.invalid/npm/\nlegacy-peer-deps\n');
  run('add', '.'); run('commit', '-m', 'flag sem valor');
  const bare = await addRepository(checkout, root);
  assert.deepEqual((await listRepositories(root))[0].manifest.npmConfig, { 'legacy-peer-deps': true });
  await removeRepository(bare.id, root);
  await writeFile(path.join(checkout, '.npmrc'), 'registry=https://example.invalid/npm/\n');
  run('add', '.'); run('commit', '-m', 'sem a flag');
  const plain = await addRepository(checkout, root);
  assert.deepEqual((await listRepositories(root))[0].manifest.npmConfig, {});
  await removeRepository(plain.id, root);
});

test('entrada do catálogo que esta versão não lê é deixada de fora e o resto do catálogo segue', async t => {
  const { listRepositories } = await import('../../src/application/catalog.mjs');
  const { writeFile } = await import('node:fs/promises');
  const root = await fixture(t);
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: [
    { id: 'x', checkoutPath: 'relativo', defaultBranch: 'main', addedAt: 'agora' }, 'lixo', null,
    { id: 'y', checkoutPath: '/tmp/y', defaultBranch: 'main', addedAt: 'agora', campoDeOutraVersao: true }] }));
  assert.deepEqual(await listRepositories(root, { withBroken: true }).then(list => list.map(item => item.id)), ['y']);
});
