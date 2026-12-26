import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { addRepository } from '../../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { exportConfiguration, planImport, applyImport } from '../../../../../../src/contexts/projects/application/configuration/transfer/config-transfer.mjs';

async function setup(t) {
  const root = await fixture(t), checkout = path.join(root, 'checkout');
  await mkdir(checkout);
  const binary = await resolveBinary('git');
  const git = (...args) => execFileSync(binary, ['-C', checkout, ...args], { stdio: 'ignore' });
  git('init'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'fixture-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  git('add', '.'); git('commit', '-m', 'fixture');
  git('remote', 'add', 'origin', 'https://user:private-token@example.invalid/team/repo.git');
  const repo = await addRepository(checkout, root);
  return { root, checkout, repo, git };
}

test('exporta projeção segura, sem credenciais, caminhos locais ou conteúdo de env', async t => {
  const { root } = await setup(t);
  const document = await exportConfiguration({ root });
  const text = JSON.stringify(document);
  assert.equal(document.projects[0].git.remoteUrl, 'https://example.invalid/team/repo');
  assert.equal(document.projects[0].runProfiles, undefined, 'o que roda vem do arquivo do projeto, não da exportação');
  assert.equal(document.projects[0].linkedEnvFileNames, undefined);
  assert.ok(document.projects[0].manifest.platforms);
  assert.ok(Array.isArray(document.projects[0].manifest.variants));
  assert.ok(!text.includes('private-token') && !text.includes(root));
});

test('origem ssh com porta é aceita e a exportação segue sem o projeto cuja pasta sumiu, que é nomeado', async t => {
  const { root, checkout, git } = await setup(t);
  git('remote', 'set-url', 'origin', 'ssh://git@example.invalid:7999/team/repo.git');
  const document = await exportConfiguration({ root });
  assert.equal(document.projects[0].git.remoteUrl, 'https://example.invalid/team/repo');
  await rm(checkout, { recursive: true });
  const skipped = [];
  const without = await exportConfiguration({ root, skipped });
  assert.deepEqual(without.projects, []);
  assert.equal(skipped[0].code, 'CONFIG_PROJECT_UNREADABLE');
  assert.equal((await planImport({ root, document })).projects[0].needsPath, true);
});

test('documento com perfis de execução ou arquivo de variáveis é recusado: o formato não existe mais', async t => {
  const { root } = await setup(t);
  const document = await exportConfiguration({ root });
  for (const extra of [{ runProfiles: {} }, { linkedEnvFileNames: {} }]) {
    await assert.rejects(planImport({ root, document: { ...document, projects: [{ ...document.projects[0], ...extra }] } }), { code: 'CONFIG_INVALID' });
  }
});

test('configuração genérica é exportada e importada para outro catálogo', async t => {
  const { root, checkout, repo } = await setup(t);
  const document = await exportConfiguration({ root });
  const destination = await fixture(t);
  const plan = await planImport({ root: destination, document });
  assert.equal(plan.projects[0].needsPath, true);
  await applyImport({ root: destination, document, choices: { paths: { [repo.id]: checkout } } });
  const imported = await exportConfiguration({ root: destination });
  assert.deepEqual(imported.projects[0].manifest.stages, document.projects[0].manifest.stages);
});

test('plano corresponde por remoto e não escreve; valida aninhamento e paths de novos projetos', async t => {
  const { root, repo } = await setup(t);
  const document = await exportConfiguration({ root });
  document.projects[0].id = 'local.some-other-id';
  document.settings.remoteHostAllowlist = ['example.invalid'];
  const before = await readFile(path.join(root, 'catalog.json'), 'utf8');
  const plan = await planImport({ root, document });
  assert.equal(plan.projects[0].localId, repo.id);
  assert.equal(plan.projects[0].needsPath, false);
  assert.ok(plan.conflicts.some(c => c.kind === 'settings' && c.field === 'remoteHostAllowlist'));
  assert.equal(await readFile(path.join(root, 'catalog.json'), 'utf8'), before);
  const invalid = structuredClone(document); invalid.projects[0].manifest.stages.dev = { angularConfiguration: null, secret: 'value' };
  await assert.rejects(planImport({ root, document: invalid }), { code: 'CONFIG_INVALID' });
  document.projects[0].git.remoteUrl = 'https://other.invalid/team/repo';
  assert.equal((await planImport({ root, document })).projects[0].needsPath, true);
  await assert.rejects(applyImport({ root, document, lock: {} }), { code: 'CONFIG_INVALID' });
  assert.equal(await readFile(path.join(root, 'catalog.json'), 'utf8'), before);
});


test('ajuste importado chega a quem acompanha os ajustes (como o limite de log do núcleo), sem reiniciar', async t => {
  const { onSettingsChanged } = await import('../../../../../../src/contexts/settings/infrastructure/preferences/settings.mjs');
  const { root } = await setup(t);
  const document = await exportConfiguration({ root });
  document.settings.remoteHostAllowlist = ['example.invalid'];
  const seen = [];
  const stop = onSettingsChanged(value => seen.push(value.remoteHostAllowlist));
  t.after(stop);
  await applyImport({ root, document, choices: { conflicts: { 'settings:remoteHostAllowlist': 'file' } } });
  assert.deepEqual(seen, [['example.invalid']]);
});
