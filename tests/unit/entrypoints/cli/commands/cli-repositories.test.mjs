import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { parseArguments, sourceRoots } from '../../../../../src/entrypoints/cli/arguments/arguments.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('CLI reconhece comandos de catálogo e rejeita opções de outro comando', () => {
  assert.equal(parseArguments(['repos', 'list', '--json']).command, 'repos.list');
  assert.equal(parseArguments(['repos', 'add', '--path', '/tmp/repo']).options.path, '/tmp/repo');
  assert.equal(parseArguments(['repos', 'remove', '--repo', 'local.example-app-000000000000']).options.repo, 'local.example-app-000000000000');
  assert.equal(parseArguments(['session', 'list', '--json']).command, 'session.list');
  assert.equal(parseArguments(['session', 'stop', '--session', '123']).options.session, '123');
  assert.equal(parseArguments(['session', 'plan', '--repo', 'local.example-app-000000000000', '--stage', 'dsv']).command, 'session.plan');
  assert.throws(() => parseArguments(['repos', 'list', '--path', '/tmp/repo']), { code: 'ARGUMENT_INVALID' });
  assert.throws(() => parseArguments(['repos', 'unknown']), { code: 'COMMAND_INVALID' });
});

test('diretório de dados não é confundido com checkout de repositório', t => {
  const original = process.env.MR_DATA_DIR;
  t.after(() => { if (original === undefined) delete process.env.MR_DATA_DIR; else process.env.MR_DATA_DIR = original; });
  process.env.MR_DATA_DIR = '/tmp/runner-data';
  assert.equal(Object.hasOwn(sourceRoots({}), 'data'), false);
});

test('CLI adiciona e remove repositório em catálogo isolado', async t => {
  const root = await fixture(t), checkout = path.join(root, 'checkout');
  await mkdir(checkout);
  const exec = promisify(execFile), git = await resolveBinary('git');
  const runGit = (...args) => exec(git, ['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args]);
  await runGit('init');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await runGit('add', '.'); await runGit('commit', '-m', 'fixture');
  const cli = (...args) => exec(process.execPath, ['src/cli.mjs', ...args, '--json'], { env: { ...process.env, MR_DATA_DIR: root } });
  const id = JSON.parse((await cli('repos', 'add', '--path', checkout)).stdout).id;
  assert.match(id, /^local\.example-app-/);
  assert.equal(JSON.parse((await cli('repos', 'list')).stdout).repositories.length, 1);
  assert.equal(JSON.parse((await cli('repos', 'remove', '--repo', id)).stdout).removed, true);
  assert.equal(JSON.parse((await cli('repos', 'list')).stdout).repositories.length, 0);
});

test('CLI imprime frase do catálogo e o gerenciador detectado quando o layout não é npm', async t => {
  const root = await fixture(t), checkout = path.join(root, 'bun-app');
  await mkdir(checkout);
  const exec = promisify(execFile), git = await resolveBinary('git');
  const runGit = (...args) => exec(git, ['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args]);
  await runGit('init');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'bun-app', packageManager: 'bun@1.1.0', engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'bun.lock'), '');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await runGit('add', '.'); await runGit('commit', '-m', 'fixture');
  const failed = await exec(process.execPath, ['src/cli.mjs', 'repos', 'add', '--path', checkout, '--json'], { env: { ...process.env, MR_DATA_DIR: root } }).catch(error => error);
  const result = JSON.parse(failed.stdout);
  assert.equal(result.code, 'PACKAGE_LAYOUT_UNSUPPORTED');
  assert.match(result.message, /formato de dependências que o Runner ainda não aceita/);
  assert.match(result.detail, /Detectado: o bun ainda não é suportado; use npm, yarn ou pnpm\./);
});

test('CLI lista catálogo vazio no diretório de dados selecionado', async t => {
  const root = await fixture(t);
  const { stdout } = await promisify(execFile)(process.execPath, ['src/cli.mjs', 'repos', 'list', '--json'], {
    env: { ...process.env, MR_DATA_DIR: root },
  });
  assert.deepEqual(JSON.parse(stdout), { repositories: [] });
  const sessions = await promisify(execFile)(process.execPath, ['src/cli.mjs', 'session', 'list', '--json'], {
    env: { ...process.env, MR_DATA_DIR: root },
  });
  assert.deepEqual(JSON.parse(sessions.stdout), { sessions: [] });
  const plan = await promisify(execFile)(process.execPath, ['src/cli.mjs', 'session', 'plan', '--repo', 'local.example-app-000000000000', '--stage', 'dsv', '--json'], {
    env: { ...process.env, MR_DATA_DIR: root },
  }).catch(error => { assert.equal(error.code, 2); return error; });
  const result = JSON.parse(plan.stdout);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.items[0].code, 'ADAPTER_NOT_INSTALLED');
  assert.equal(result.planDigest, null);
  const direct = await promisify(execFile)(process.execPath, ['--input-type=module', '-e',
    "import {planSession} from './src/contexts/sessions/application/start/plan-session.mjs';console.log(JSON.stringify(await planSession({repositoryId:'local.example-app-000000000000',stage:'dsv',platform:'web',variant:'',sourceMode:'ref'})))"],
  { env: { ...process.env, MR_DATA_DIR: root } });
  // Same plan through CLI and core; per-check timings are measurements, not part of the result.
  const { timings: _directTimings, ...directPlan } = JSON.parse(direct.stdout);
  const { timings: _cliTimings, ...cliPlan } = result;
  assert.deepEqual(directPlan, cliPlan);
});

test('CLI lista o cadastro sem manifesto com a orientação e permite removê-lo', async t => {
  const root = await fixture(t), id = 'local.stale-000000000000';
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: [{ id, checkoutPath: path.join(root, 'stale'), defaultBranch: 'HEAD', addedAt: '2026-10-30T00:00:00Z' }] }));
  const cli = (...args) => promisify(execFile)(process.execPath, ['src/cli.mjs', ...args, '--json'], { env: { ...process.env, MR_DATA_DIR: root } });
  const [entry] = JSON.parse((await cli('repos', 'list')).stdout).repositories;
  assert.deepEqual({ id: entry.id, problem: entry.problem, message: entry.message },
    { id, problem: 'REGISTRATION_INVALID', message: 'O cadastro deste projeto está inválido. Remova o projeto da lista e cadastre de novo.' });
  assert.equal(JSON.parse((await cli('repos', 'remove', '--repo', id)).stdout).removed, true);
  assert.deepEqual(JSON.parse((await cli('repos', 'list')).stdout).repositories, []);
});
