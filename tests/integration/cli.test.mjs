import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('CLI session.start dry-run from external cwd emits JSON, never acquires lock or starts a session', async () => {
  // The data directory must be a canonical path: os.tmpdir() is a symlink on macOS.
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mobile-runner-cli-')));
  const isolatedDataDir = path.join(directory, 'runner-data');
  const checkout = path.join(directory, 'checkout');
  await mkdir(checkout);
  await mkdir(isolatedDataDir, { mode: 0o700 });
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { stdio: 'ignore' });
  git('init'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'fixture-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { prod: { web: { scripts: ['start'] } } } }));
  git('add', '.'); git('commit', '-m', 'fixture');
  // Through the CLI so the data directory is the isolated one (modules read it once, at load).
  const added = spawnSync(process.execPath, [path.resolve('src/cli.mjs'), 'repos', 'add', '--path', checkout, '--json'],
    { cwd: directory, encoding: 'utf8', timeout: 30000, env: { ...process.env, MR_DATA_DIR: isolatedDataDir } });
  assert.equal(added.status, 0, added.stdout + added.stderr);
  const repository = JSON.parse(added.stdout);
  const catalog = await readFile(path.join(isolatedDataDir, 'catalog.json'), 'utf8');
  const executable = path.resolve('src/cli.mjs');
  const common = ['session', 'start', '--json', '--dry-run', '--repo', repository.id, '--stage', 'prod',
    '--platform', 'web', '--source', 'local', '--plan-digest', 'a'.repeat(64)];
  const invoke = additional => spawnSync(process.execPath, [executable, ...common, ...additional], {
    cwd: directory, encoding: 'utf8', timeout: 15000, env: { ...process.env, MR_DATA_DIR: isolatedDataDir },
  });
  try {
    const dry = invoke([]);
    assert.equal(dry.status, 2, dry.stderr);
    assert.deepEqual(JSON.parse(dry.stdout), { status: 'NOT_RUN', reason: 'DRY_RUN', preflight: 'NOT_VERIFIED' });
    assert.equal(await readFile(path.join(isolatedDataDir, 'catalog.json'), 'utf8'), catalog);
    assert.equal(existsSync(path.join(isolatedDataDir, 'sessions')), false, 'dry-run must not create a session');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('CLI errors redact arguments and return failure status', () => {
  const result = spawnSync(process.execPath, ['src/cli.mjs', 'session', 'start', '--command', 'PRIVATE_SENTINEL'], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert(!result.stdout.includes('PRIVATE_SENTINEL'));
  assert.equal(JSON.parse(result.stdout).code, 'ARGUMENT_INVALID');
});
