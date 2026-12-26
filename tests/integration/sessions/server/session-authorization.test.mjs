import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { setRepositoryStages } from '../../../../src/contexts/projects/application/configuration/document/project-stages.mjs';
import { addRepository } from '../../../../src/contexts/projects/application/registration/register-project.mjs';
import { createSessionCoordinator } from '../../../../src/contexts/sessions/application/start/start-session.mjs';
import { computeSessionPlanDigest } from '../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';

test('a partida fica vinculada ao plano e ao intent, sem campos extras', async t => {
  const root = await fixture(t), checkout = path.join(root, 'app');
  await mkdir(checkout);
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'generic-app', engines: { node: '>=22' }, scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3,
    environments: { dev: { web: { scripts: ['start'] } } } }));
  git('add', '.'); git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  const repo = await addRepository(checkout, root);
  await setRepositoryStages(repo.id, { dev: { angularConfiguration: null } }, root);
  const intent = { repositoryId: repo.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'HEAD' };
  const evidence = { commitSha: git('rev-parse', 'HEAD'), dependencyKey: 'b'.repeat(64), configDigest: 'c'.repeat(64) };
  const planDigest = computeSessionPlanDigest(intent, evidence);
  const planner = async () => ({ status: 'READY', planDigest, evidence, items: [{ status: 'ok' }] });
  let launches = 0;
  const coordinator = createSessionCoordinator({ root, planner,
    runtimeResolver: async () => ({ version: process.versions.node, nodePath: process.execPath, npmCliPath: process.execPath }),
    npmrcReader: async () => ({}), registryResolver: () => 'https://registry.example.invalid/',
    fingerprintDependencies: async () => ({ key: evidence.dependencyKey }),
    installDependencies: async () => ({ key: evidence.dependencyKey }),
    materializer: async () => ({ configDigest: evidence.configDigest, env: {} }),
    reservePort: async () => ({ port: 4200, release: async () => {} }),
    adapter: async () => {
      launches++;
      let finish; const completed = new Promise(resolve => { finish = resolve; });
      return { port: 4200, serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed,
        stop: async () => { finish({ status: 'STOPPED' }); return completed; } };
    } });
  await assert.rejects(coordinator.start({ ...intent, prodConfirmed: true }, { planDigest }), { code: 'COMMAND_INVALID' });
  await assert.rejects(coordinator.start({ ...intent, variant: 'other' }, { planDigest }), { code: 'PREFLIGHT_STALE' });
  await assert.rejects(coordinator.start(intent, { planDigest: 'd'.repeat(64) }), { code: 'PREFLIGHT_STALE' });
  assert.equal(launches, 0);
  const session = await coordinator.start(intent, { planDigest });
  assert.equal(session.state, 'RUNNING');
  assert.equal(launches, 1);
  await coordinator.stop(session.id);
});
