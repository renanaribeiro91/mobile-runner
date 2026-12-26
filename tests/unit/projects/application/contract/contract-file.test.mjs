import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile, readdir, symlink, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { readProjectContract, saveProjectContract } from '../../../../../src/contexts/projects/application/contract/reading/contract-file.mjs';
import { planSession } from '../../../../../src/contexts/sessions/application/start/plan-session.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const CONTRACT = { schemaVersion: 3, environments: { dev: { name: 'Dev', web: { scripts: ['start'] } } } };

async function setup(t, contract = CONTRACT) {
  const root = await fixture(t), checkout = path.join(root, 'checkout');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8', timeout: 20000 }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.0.0', scripts: { start: 'ng serve', 'b:dev': 'x', 'install:ci': 'x' } }));
  await writeFile(path.join(checkout, '.nvmrc'), '20.11.1');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  if (contract) await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify(contract));
  run('add', '-A');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  run('branch', '-M', 'main');
  const repository = await addRepository(checkout, root);
  return { root, checkout, run, id: repository.id };
}

test('lê o contrato da versão, os scripts do package.json, o que cada combinação configura e se pode editar', async t => {
  const { root, id } = await setup(t);
  const view = await readProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'main' }, { root });
  assert.equal(view.file, '.mobile-runner.json');
  assert.equal(view.present, true);
  assert.equal(view.editable, true);
  assert.equal(view.folderBranch, 'main');
  assert.deepEqual(view.version, { mode: 'ref', ref: 'main', branch: 'main', sha: view.version.sha });
  assert.deepEqual(view.scripts, ['start', 'b:dev', 'install:ci']);
  assert.equal(view.contract.environments.dev.web.scripts[0], 'start');
  assert.equal(view.availability[''].dev.web.available, true);
  assert.equal(view.availability[''].dev.android.available, false);
  assert.equal(view.invalid, undefined);
  assert.equal('detected' in view, false);
  const local = await readProjectContract({ repositoryId: id, sourceMode: 'local' }, { root });
  assert.equal(local.editable, true);
  assert.equal(local.version.mode, 'local');
});

test('outra branch aparece só para leitura', async t => {
  const { root, id, run } = await setup(t);
  run('branch', 'feat/outra');
  const view = await readProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'feat/outra' }, { root });
  assert.equal(view.editable, false);
  assert.equal(view.folderBranch, 'main');
  assert.equal(view.present, true);
  assert.equal(view.draft, undefined);
});

test('sem arquivo mostra o rascunho detectado, só onde se pode salvar', async t => {
  const { root, id, run } = await setup(t, null);
  const view = await readProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'main' }, { root });
  assert.equal(view.present, false);
  assert.equal(view.contract, null);
  assert.equal(view.draft.contract.schemaVersion, 3);
  assert.ok(view.draft.notes.length > 0);
  run('branch', 'feat/outra');
  assert.equal((await readProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'feat/outra' }, { root })).draft, undefined);
});

test('arquivo inválido volta com a linha, a propriedade e a correção em vez de falhar', async t => {
  const { root, id, checkout } = await setup(t);
  await writeFile(path.join(checkout, '.mobile-runner.json'), '{\n  "schemaVersion": 3,\n  "environments": {}\n}\n');
  const view = await readProjectContract({ repositoryId: id, sourceMode: 'local' }, { root });
  assert.equal(view.contract, null);
  assert.equal(view.present, true);
  assert.equal(view.invalid.field, 'environments');
  assert.equal(view.invalid.line, 3);
  assert.match(view.invalid.message, /^Linha 3, "environments": precisa de pelo menos 1 entrada\(s\)\./);
});

test('salvar grava o arquivo formatado, atomicamente, sem tocar em mais nada, e a origem local já o usa', async t => {
  const { root, id, checkout, run } = await setup(t, null);
  const before = await readdir(checkout);
  const saved = await saveProjectContract({ repositoryId: id, sourceMode: 'local', contract: CONTRACT }, { root });
  assert.deepEqual(saved, { saved: true, file: '.mobile-runner.json', branch: 'main', missingScripts: [] });
  assert.equal(await readFile(path.join(checkout, '.mobile-runner.json'), 'utf8'), `${JSON.stringify(CONTRACT, null, 2)}\n`);
  assert.deepEqual((await readdir(checkout)).filter(name => !before.includes(name)), ['.mobile-runner.json'], 'nenhum temporário sobra');
  assert.equal(run('status', '--porcelain'), '?? .mobile-runner.json', 'só o arquivo muda; commit e push são da pessoa');
  const view = await readProjectContract({ repositoryId: id, sourceMode: 'local' }, { root });
  assert.equal(view.present, true);
  const options = { root, env: { HOME: root, PATH: process.env.PATH ?? '' }, portProbe: async () => true, diskStat: async () => ({ bavail: 20 * 1024 ** 3, bsize: 1 }), runtimeResolver: async () => ({ version: '20.11.1' }) };
  const plan = await planSession({ repositoryId: id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'local' }, options);
  assert.equal(plan.items.find(item => item.id === 'branch').status, 'ok');
  assert.equal(plan.items.find(item => item.id === 'stage').status, 'ok');
});

test('salvar diz os scripts que a versão não tem, sem impedir', async t => {
  const { root, id } = await setup(t);
  const saved = await saveProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'main',
    contract: { ...CONTRACT, install: 'nao-tem', environments: { dev: { web: { scripts: ['start'] }, android: { scripts: ['b:dev', 'faltando'] } } } } }, { root });
  assert.deepEqual(saved.missingScripts, ['nao-tem', 'faltando']);
});

test('só salva na versão em que a pasta está: outra branch e HEAD solto são recusados', async t => {
  const { root, id, run } = await setup(t);
  run('branch', 'feat/outra');
  await assert.rejects(saveProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'feat/outra', contract: CONTRACT }, { root }), { code: 'PROJECT_CONTRACT_NOT_EDITABLE', details: { branch: 'feat/outra', folderBranch: 'main' } });
  assert.equal((await saveProjectContract({ repositoryId: id, sourceMode: 'ref', ref: 'main', contract: CONTRACT }, { root })).branch, 'main');
  run('checkout', '-q', '--detach');
  await assert.rejects(saveProjectContract({ repositoryId: id, sourceMode: 'local', contract: CONTRACT }, { root }), { code: 'PROJECT_CONTRACT_NOT_EDITABLE' });
});

test('o contrato salvo passa pelo mesmo parser: inválido não grava e diz a linha', async t => {
  const { root, id, checkout } = await setup(t);
  const original = await readFile(path.join(checkout, '.mobile-runner.json'), 'utf8');
  const error = await saveProjectContract({ repositoryId: id, sourceMode: 'local', contract: { ...CONTRACT, run: {} } }, { root }).catch(failure => failure);
  assert.equal(error.code, 'PROJECT_CONTRACT_INVALID');
  assert.equal(error.details.field, 'run');
  assert.ok(error.details.line > 1);
  assert.equal(await readFile(path.join(checkout, '.mobile-runner.json'), 'utf8'), original);
});

test('arquivo que é um link simbólico não é seguido nem trocado', async t => {
  const { root, id, checkout } = await setup(t, null);
  await writeFile(path.join(checkout, 'outro.json'), 'fora');
  await symlink('outro.json', path.join(checkout, '.mobile-runner.json'));
  await assert.rejects(saveProjectContract({ repositoryId: id, sourceMode: 'local', contract: CONTRACT }, { root }), { code: 'PATH_ESCAPE' });
  assert.equal(await readFile(path.join(checkout, 'outro.json'), 'utf8'), 'fora');
  assert.ok((await lstat(path.join(checkout, '.mobile-runner.json'))).isSymbolicLink());
  await rm(path.join(checkout, '.mobile-runner.json'));
});

test('sem arquivo na versão, a leitura diz só isso e não varre outras branches', async t => {
  const { root, id, run } = await setup(t);
  run('checkout', '-q', '-b', 'feat/sem-config');
  run('rm', '-q', '.mobile-runner.json');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'sem config');
  const view = await readProjectContract({ repositoryId: id, sourceMode: 'local' }, { root });
  assert.equal(view.present, false);
  assert.equal('configuredIn' in view, false);
});

test('as plataformas do menu vêm do arquivo da pasta, em cache, e acompanham a edição do arquivo', async t => {
  const { root, id, checkout } = await setup(t);
  assert.deepEqual((await readProjectContract({ repositoryId: id, sourceMode: 'local', platformsOnly: true }, { root })).platforms, ['web']);
  const edited = { ...CONTRACT, environments: { dev: { name: 'Dev', web: { scripts: ['start'] }, android: { scripts: ['b:dev'] } } } };
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify(edited, null, 2));
  assert.deepEqual((await readProjectContract({ repositoryId: id, sourceMode: 'local', platformsOnly: true }, { root })).platforms, ['web', 'android']);
  await rm(path.join(checkout, '.mobile-runner.json'));
  assert.deepEqual((await readProjectContract({ repositoryId: id, sourceMode: 'local', platformsOnly: true }, { root })).platforms, []);
});
