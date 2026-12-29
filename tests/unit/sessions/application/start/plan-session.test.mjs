import test from 'node:test';
import { caFile } from '../../../../../src/contexts/toolchain/infrastructure/environment/certificates/corporate-ca.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile, stat, utimes, rm } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { fixture } from '../../../../support/core/helpers.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { tokenKeyFor } from '../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.mjs';
import { FALLBACK_REGISTRY_URL } from '../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.constants.mjs';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { findIdenticalSession } from '../../../../../src/contexts/sessions/application/start/identical-session.mjs';
import { linkableProjects } from '../../../../../src/contexts/sessions/application/links/linkable-projects.mjs';
import { planSession } from '../../../../../src/contexts/sessions/application/start/plan-session.mjs';
import { reachesMacOverLan } from '../../../../../src/contexts/sessions/application/plan/machine/check-device.mjs';
import { fixedPortConflict } from '../../../../../src/contexts/sessions/application/stop/port-conflict.mjs';
import { createSession } from '../../../../../src/contexts/sessions/application/store/session-store.mjs';
import { withLinkUsers } from '../../../../../src/contexts/sessions/application/links/session-links.mjs';
import { computeSessionPlanDigest } from '../../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';
import { runnerSourceHash } from '../../../../../src/contexts/source/infrastructure/evidence/runner-source.mjs';
import { setSettings } from '../../../../../src/contexts/settings/infrastructure/preferences/settings.mjs';
import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';

const GROUPS = ['branch', 'node', 'registry', 'config', 'stage', 'workspace', 'remote', 'platform', 'disk', 'port'];
const CONTRACT = {
  schemaVersion: 3,
  environments: { dev: { name: 'Desenvolvimento', web: { scripts: ['runner:start'], port: 4201 } } },
  variables: [{ name: 'API_KEY', environments: ['dev'] }, { name: 'OPTIONAL_KEY', optional: true }],
};
const group = (report, id) => report.items.find(item => item.id === id);

async function setup(t, { nvmrc = '20.11.1', secret = 'synthetic-config-value', projectNpmrc, contract = CONTRACT, shared, dir = 'checkout' } = {}) {
  const root = shared ?? await fixture(t), checkout = path.join(root, dir);
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const runGit = (...args) => execFileSync(git, ['-C', checkout, ...args], {
    encoding: 'utf8', timeout: 20000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
  }).trim();
  runGit('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.0.0', scripts: { 'runner:start': 'ng serve' } }));
  await writeFile(path.join(checkout, '.nvmrc'), nvmrc);
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify(contract));
  if (projectNpmrc !== undefined) await writeFile(path.join(checkout, '.npmrc'), projectNpmrc);
  const commit = () => {
    runGit('add', '-A');
    runGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
    return runGit('rev-parse', 'HEAD');
  };
  const sha = commit();
  runGit('branch', '-M', 'main');
  const repository = await addRepository(checkout, root);
  const intent = { repositoryId: repository.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'main' };
  const npmrc = path.join(root, 'fixture.npmrc'), tokenKey = tokenKeyFor(FALLBACK_REGISTRY_URL);
  const sdk = path.join(root, 'android-sdk');
  for (const tool of ['platform-tools/adb', 'emulator/emulator', 'cmdline-tools/latest/bin/avdmanager']) {
    await mkdir(path.dirname(path.join(sdk, tool)), { recursive: true });
    await writeFile(path.join(sdk, tool), '#!/bin/sh\n', { mode: 0o755 });
  }
  const env = { HOME: root, PATH: process.env.PATH ?? '', NPM_CONFIG_USERCONFIG: npmrc };
  // The device's checks run the computer's own SDK: this one answers nothing, on any computer.
  const previous = process.env.ANDROID_HOME;
  process.env.ANDROID_HOME = sdk;
  t.after(() => { if (previous === undefined) delete process.env.ANDROID_HOME; else process.env.ANDROID_HOME = previous; });
  const options = { root, env, portProbe: async () => true,
    diskStat: async () => ({ bavail: 20 * 1024 ** 3, bsize: 1 }),
    runtimeResolver: async () => ({ version: '20.11.1' }),
    secretBridge: { get: async (scope, key) => scope === `${repository.id}/dev` && key === 'API_KEY' ? secret : undefined },
  };
  return { root, checkout, npmrc, tokenKey, runGit, commit, sha, intent, options };
}

function assertUnreadyReport(report) {
  assert.equal(report.status, report.items.some(item => item.status === 'blocked') ? 'BLOCKED' : 'INCOMPLETE');
  assert.deepEqual(report.items.map(item => item.id), GROUPS);
  assert.equal(report.planDigest, null);
  assert.match(report.preflightFingerprint, /^[0-9a-f]{64}$/);
  assert.ok(report.items.every(item => ['ok', 'warn', 'blocked', 'pending'].includes(item.status) && typeof item.message === 'string' && item.message.length));
}

test('sem catálogo reporta grupos sem inventar prontidão', async t => {
  const root = await fixture(t);
  const report = await planSession({ repositoryId: 'local.missing-123', stage: 'dev', platform: 'web' }, { root, env: { HOME: root }, portProbe: async () => true });
  assertUnreadyReport(report);
  assert.equal(group(report, 'branch').code, 'ADAPTER_NOT_INSTALLED');
  assert.equal(group(report, 'node').status, 'pending');
  assert.equal(group(report, 'port').status, 'pending');
});

test('cadastro sem manifesto bloqueia o plano com a orientação de remover e cadastrar de novo', async t => {
  const root = await fixture(t), id = 'local.stale-000000000000';
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: [{ id, checkoutPath: path.join(root, 'stale'), defaultBranch: 'HEAD', addedAt: '2026-10-30T00:00:00Z' }] }));
  const report = await planSession({ repositoryId: id, stage: 'dev', platform: 'web' }, { root, env: { HOME: root }, portProbe: async () => true });
  assertUnreadyReport(report);
  assert.equal(group(report, 'branch').code, 'REGISTRATION_INVALID');
  assert.match(group(report, 'branch').message, /Remova o projeto da lista e cadastre de novo/);
});

test('o Start reaproveita o plano que a tela acabou de mostrar; sem o pedido de reaproveitar, ou com "verificar de novo", o plano é refeito', async t => {
  const { intent, options } = await setup(t);
  let reads = 0;
  const counting = { ...options, runtimeResolver: async () => { reads++; return { version: '20.11.1' }; } };
  const shown = await planSession(intent, counting);
  assert.equal(shown.status, 'READY', JSON.stringify(shown.items));
  assert.equal(reads, 1);
  assert.equal((await planSession(intent, { ...counting, reuseShown: true })).planDigest, shown.planDigest);
  assert.equal(reads, 1, 'o Start não refaz o que a tela acabou de conferir');
  await planSession(intent, counting);
  await planSession({ ...intent, fresh: true }, { ...counting, reuseShown: true });
  assert.equal(reads, 3, 'sem o pedido, ou com verificar de novo, confere tudo outra vez');
});

test('projeto inspecionado lê contrato do commit e emite digest vinculado à intenção e às provas', async t => {
  const { sha, checkout, intent, options } = await setup(t);
  await writeFile(path.join(checkout, '.nvmrc'), 'lts/*');
  const report = await planSession(intent, { ...options, runtimeResolver: async workspace => {
    assert.equal(await readFile(path.join(workspace, '.nvmrc'), 'utf8'), '20.11.1');
    return { version: '20.11.1' };
  } });
  assert.equal(report.status, 'READY', JSON.stringify(report.items));
  assert.equal(report.planDigest, computeSessionPlanDigest(intent, report.evidence));
  assert.notEqual(report.planDigest, computeSessionPlanDigest({ ...intent, stage: 'other' }, report.evidence));
  assert.notEqual(report.planDigest, computeSessionPlanDigest(intent, { ...report.evidence, runnerSourceHash: '0'.repeat(64) }));
  assert.notEqual(report.planDigest, computeSessionPlanDigest(intent, { ...report.evidence, sourceGraph: { ...report.evidence.sourceGraph, inspectorVersion: 99 } }));
  assert.equal(report.evidence.commitSha, sha);
  assert.equal(report.appVersion, '1.0.0');
  assert.ok(report.evidence.sourceGraph.facts.some(fact => fact.relativePath === '.mobile-runner.json' && fact.repoSha === sha && /^[a-f0-9]{64}$/.test(fact.observed)));
  assert.match(report.evidence.dependencyKey, /^[a-f0-9]{64}$/);
  assert.match(report.evidence.configDigest, /^[a-f0-9]{64}$/);
  assert.equal(group(report, 'stage').status, 'ok');
  assert.equal(group(report, 'remote').status, 'ok');
  assert.deepEqual(group(report, 'config'), { ...group(report, 'config'), status: 'ok', message: 'Configuração do ambiente pronta.' });
  assert.doesNotMatch(JSON.stringify(report), /synthetic-config-value/);
});

test('.npmrc do commit entra no grafo sem publicar seu conteúdo', async t => {
  const { sha, intent, options } = await setup(t, { projectNpmrc: '# private-project-token-fixture\n' });
  const report = await planSession(intent, options);
  assert.equal(report.status, 'READY', JSON.stringify(report.items));
  const fact = report.evidence.sourceGraph.facts.find(item => item.relativePath === '.npmrc');
  assert.equal(fact.repoSha, sha);
  assert.match(fact.observed, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(report), /private-project-token-fixture/);
});

test('registry usa credencial e CA sem vazá-las; falha bloqueia sem cache e cache evita sondagem', async t => {
  const { root, intent, options } = await setup(t);
  await setSettings({ registryUrl: 'https://registry.example.invalid/' }, root);
  let calls = 0, observed;
  const shared = { ...options, runtimeResolver: async () => ({ version: '20.11.1', nodePath: '/node', npmCliPath: '/npm' }),
    secretBridge: { get: async (scope, key) => scope === 'registry/default' && key === 'TOKEN' ? 'secure-sentinel' : key === 'API_KEY' ? 'synthetic-config-value' : undefined },
    registryPing: async args => { calls++; observed = args; return { status: 'ok', authenticationVerified: false }; } };
  const report = await planSession(intent, shared);
  assert.equal(report.status, 'READY', JSON.stringify(report.items));
  assert.equal(calls, 1);
  assert.equal(observed.token, 'secure-sentinel');
  // The authorities are the computer's own (AD: the Runner only reads them): with any installed, npm gets them all in one file.
  const trusted = await caFile(root);
  assert.equal(observed.env.NODE_EXTRA_CA_CERTS, trusted ?? process.env.NODE_EXTRA_CA_CERTS);
  if (trusted) assert.equal(observed.env.npm_config_cafile, trusted);
  assert.equal(group(report, 'registry').status, 'ok');
  assert.doesNotMatch(JSON.stringify(report), /secure-sentinel|synthetic-config-value/);
  let attempts = 0;
  const failed = await planSession(intent, { ...shared, registryPing: async () => { attempts++; return { status: 'blocked', code: 'REGISTRY_UNREACHABLE' }; } });
  assert.equal(attempts, 2);
  assertUnreadyReport(failed);
  assert.ok(failed.items.some(item => item.code === 'REGISTRY_UNREACHABLE'));
  const key = failed.evidence.dependencyKey;
  assert.match(key, /^[a-f0-9]{64}$/);
  await mkdir(path.join(root, 'deps', key), { recursive: true, mode: 0o700 });
  await writeFile(path.join(root, 'deps', key, '.complete'), '', { mode: 0o600 });
  const cached = await planSession(intent, { ...shared, registryPing: async () => { throw new Error('unexpected registry call'); } });
  assert.equal(cached.status, 'READY', JSON.stringify(cached.items));
  assert.equal(group(cached, 'registry').status, 'ok');
  assert.match(group(cached, 'registry').message, /já estão baixadas.*não precisa acessar registry\.example\.invalid/);
});

test('registro inalcançável é um item só, com o estado real das dependências e a ação da rede (token só quando o registro recusa)', async t => {
  const { root, intent, options } = await setup(t);
  await setSettings({ registryUrl: 'https://registry.example.invalid/' }, root);
  const shared = { ...options, runtimeResolver: async () => ({ version: '20.11.1', nodePath: '/node', npmCliPath: '/npm' }) };
  const unreachable = await planSession(intent, { ...shared, registryPing: async () => ({ status: 'blocked', code: 'REGISTRY_UNREACHABLE' }) });
  const causes = unreachable.items.filter(item => item.code === 'REGISTRY_UNREACHABLE' || item.code === 'REGISTRY_AUTH_MISSING');
  assert.deepEqual(causes.map(item => item.id), ['registry'], 'uma causa, um item: a preparação do app não repete');
  const registry = group(unreachable, 'registry');
  assert.equal(registry.status, 'blocked');
  assert.match(registry.message, /registry\.example\.invalid não está acessível agora\. Se ele fica numa rede privada \(da empresa, por VPN\), conecte-se a ela; senão confira a internet\. As dependências deste commit ainda não foram baixadas\./);
  assert.doesNotMatch(registry.message, /token|Se as dependências já/i);
  assert.notEqual(group(unreachable, 'workspace').status, 'blocked');
  assert.equal(group(unreachable, 'workspace').code, undefined);
  assert.equal(group(unreachable, 'workspace').status, 'pending', 'sem o registro, as dependências não estão conferidas: o item não afirma que estão');
  assert.match(group(unreachable, 'workspace').message, /são conferidas quando registry\.example\.invalid responder/);
  assert.equal(unreachable.status, 'BLOCKED');

  const refused = await planSession(intent, { ...shared, registryPing: async () => ({ status: 'blocked', code: 'REGISTRY_AUTH_MISSING' }) });
  assert.equal(group(refused, 'registry').code, 'REGISTRY_AUTH_MISSING');
  assert.match(group(refused, 'registry').message, /registry\.example\.invalid recusou o acesso\. Informe o token em Ajustes\./);
  assert.equal(refused.items.filter(item => item.code === 'REGISTRY_AUTH_MISSING').length, 1);
});

test('cada item do plano diz em uma linha o que é; o registro mostra o host real e a VPN', async t => {
  const { root, intent, options } = await setup(t);
  await setSettings({ registryUrl: 'https://registry.example.invalid/' }, root);
  const report = await planSession(intent, { ...options, runtimeResolver: async () => ({ version: '20.11.1', nodePath: '/node', npmCliPath: '/npm' }), registryPing: async () => ({ status: 'ok' }) });
  for (const item of report.items) assert.ok(typeof item.what === 'string' && item.what.length > 10 && !item.what.includes('\n'), `${item.id}: ${item.what}`);
  assert.equal(group(report, 'registry').what, 'O Runner baixa as dependências do projeto do registro npm configurado (registry.example.invalid).');
  assert.equal(JSON.stringify(report).toLowerCase().includes('servidor de pacotes'), false);
});

test('chave de dependências vem do commit, cache é reutilizado e snapshot temporário é removido', async t => {
  const { checkout, options, intent, sha } = await setup(t);
  let calls = 0;
  const before = await planSession(intent, { ...options, stageSource: async args => {
    calls++;
    const { stageGitSource } = await import('../../../../../src/contexts/source/infrastructure/git/sources/git-stage.mjs');
    return stageGitSource(args);
  } });
  assert.equal(before.status, 'READY', JSON.stringify(before.items));
  assert.equal(before.evidence.commitSha, sha);
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'modified-working-tree' }));
  await writeFile(path.join(checkout, 'package-lock.json'), '{"private":"untracked"}');
  const after = await planSession(intent, { ...options, stageSource: async () => { throw new Error('cache missed'); } });
  assert.equal(calls, 1);
  assert.equal(after.status, 'READY', JSON.stringify(after.items));
  assert.equal(after.evidence.dependencyKey, before.evidence.dependencyKey);
  assert.equal(after.planDigest, before.planDigest);
  assert.deepEqual((await readdir(path.join(options.root, 'preflight'))).filter(name => name.startsWith('snapshot-')), []);
});

test('falha no snapshot bloqueia, sanitiza exceção e limpa workspace', async t => {
  const { options, intent } = await setup(t);
  const report = await planSession(intent, { ...options, stageSource: async ({ destination }) => {
    await mkdir(destination); await writeFile(path.join(destination, 'private.tmp'), 'sensitive-test-data');
    throw new Error('token-private-value');
  } });
  assertUnreadyReport(report);
  assert.equal(group(report, 'workspace').status, 'blocked');
  assert.equal(report.evidence.dependencyKey, undefined);
  assert.doesNotMatch(JSON.stringify(report), /token-private-value|sensitive-test-data/);
  assert.deepEqual((await readdir(path.join(options.root, 'preflight'))).filter(name => name.startsWith('snapshot-')), []);
});

test('refs inválidas e ausentes têm diagnósticos distintos', async t => {
  const { options, intent } = await setup(t);
  for (const [change, expected] of [[{ ref: '../escape' }, 'GIT_REF_INVALID'], [{ ref: 'refs/heads/unavailable' }, 'GIT_REFERENCE_UNAVAILABLE'], [{ sourceMode: 'invalid' }, 'SOURCE_MODE_INVALID']]) {
    const report = await planSession({ ...intent, ...change }, options);
    assertUnreadyReport(report);
    assert.equal(group(report, 'branch').code, expected);
  }
});

test('Live Reload com alterações locais não avisa: acompanhar a pasta é o objetivo', async t => {
  const { checkout, options, intent } = await setup(t);
  await writeFile(path.join(checkout, 'untracked.txt'), 'fixture');
  const report = await planSession({ ...intent, sourceMode: 'local', ref: undefined }, options);
  assert.equal(group(report, 'branch').status, 'ok');
});

const LINK_CONTRACT = { ...CONTRACT, requires: [{ name: 'remote:example', variable: 'LINK_URL' }] };
const PROVIDER_CONTRACT = { ...CONTRACT, variables: [], provides: { name: 'remote:example', path: '/remoteEntry.js', label: 'Exemplo' } };

test('projeto ligado: sem escolher nada o plano não avisa; ligado, diz se inicia ou reaproveita; o que não serve é recusado', async t => {
  const consumer = await setup(t, { contract: LINK_CONTRACT });
  const { intent, options, root } = consumer;
  const provider = await setup(t, { contract: PROVIDER_CONTRACT, shared: root, dir: 'provider' });
  const alone = await planSession(intent, options);
  assert.equal(alone.status, 'READY', JSON.stringify(alone.items));
  assert.match(group(alone, 'remote').message, /endereço padrão/);
  const own = { repositoryId: provider.intent.repositoryId, sourceMode: 'local' };
  const started = await planSession({ ...intent, links: [own] }, options);
  assert.equal(started.status, 'READY', JSON.stringify(started.items));
  assert.match(group(started, 'remote').message, /: main · local, inicia com a sessão/);
  const running = await createSession(root);
  await writeFile(path.join(running.root, 'session.json'), JSON.stringify({ ...running.state, state: 'RUNNING', remoteUrl: 'http://127.0.0.1:4202/remoteEntry.js', repositoryId: provider.intent.repositoryId, commitSha: provider.sha }));
  assert.match(group(await planSession({ ...intent, links: [own] }, options), 'remote').message, /: main · local, já em execução/);
  const unknown = await planSession({ ...intent, links: [{ repositoryId: 'nao-cadastrado', sourceMode: 'local' }] }, options);
  assertUnreadyReport(unknown);
  assert.equal(group(unknown, 'remote').code, 'REMOTE_LINK_UNVERIFIED');
  assert.equal(group(await planSession({ ...intent, links: [{ repositoryId: intent.repositoryId, sourceMode: 'local' }] }, options), 'remote').code, 'REMOTE_LINK_UNVERIFIED');
});

const announced = async (root, provider, extra) => {
  const session = await createSession(root);
  await writeFile(path.join(session.root, 'session.json'), JSON.stringify({ ...session.state, state: 'RUNNING', remoteUrl: 'http://127.0.0.1:4202/remoteEntry.js', commitSha: provider.sha, ...extra }));
  return session.state.id;
};

test('projeto ligado em outra versão é outra sessão: inicia ao lado, e só a porta fixa ocupada pela outra versão conflita', async t => {
  const { intent, options, root } = await setup(t, { contract: LINK_CONTRACT });
  const provider = await setup(t, { contract: PROVIDER_CONTRACT, shared: root, dir: 'provider' });
  provider.runGit('branch', 'feat/X');
  provider.runGit('branch', 'develop');
  const id = provider.intent.repositoryId;
  const onRef = { repositoryId: id, sourceMode: 'ref', ref: 'feat/X' };
  const remote = async (link, planOptions = options) => group(await planSession({ ...intent, links: [link] }, planOptions), 'remote');
  assert.match((await remote(onRef)).message, /: feat\/X, inicia com a sessão/);
  const sessionId = await announced(root, provider, { repositoryId: id, commit: { branch: 'develop' }, intent: { sourceMode: 'ref', ref: 'develop' } });
  assert.match((await remote({ repositoryId: id, sourceMode: 'ref', ref: 'develop' })).message, /: develop, já em execução/);
  assert.match((await remote(onRef)).message, /: feat\/X, inicia com a sessão/);
  await announced(root, provider, { repositoryId: 'banco', links: [{ repositoryId: id, sessionId, startedHere: false }] });
  const busy = await remote(onRef, { ...options, portProbe: async () => false });
  assert.deepEqual([busy.status, busy.code], ['blocked', 'PORT_IN_USE']);
  assert.match(busy.message, /^O .* usa a porta 4201 fixa, e ela está em uso pela sessão em develop\. Só uma versão dele roda por vez\.$/);
  assert.deepEqual([busy.action.kind, busy.action.sessionId, busy.action.label], ['stop-session', sessionId, 'Parar a outra e usar esta']);
  assert.deepEqual(busy.action.users, ['banco']);
});

test('a linha do projeto ligado traz o fato da sessão que roda: versão, porta, desde quando e quem a usa', async t => {
  const { intent, root } = await setup(t, { contract: LINK_CONTRACT });
  const provider = await setup(t, { contract: PROVIDER_CONTRACT, shared: root, dir: 'provider' });
  const id = provider.intent.repositoryId;
  const row = async () => (await linkableProjects(root, { repositoryId: intent.repositoryId, sourceMode: 'local' }))[0].providers[0];
  assert.deepEqual((await row()).running, []);
  const sessionId = await announced(root, provider, { repositoryId: id, port: 4201, commit: { branch: 'develop' }, intent: { sourceMode: 'ref', ref: 'develop' } });
  const [running] = (await row()).running;
  assert.deepEqual([running.id, running.version, running.branch, running.port, running.users], [sessionId, { sourceMode: 'ref', ref: 'develop' }, 'develop', 4201, []]);
  assert.match(running.since, /^\d{4}-\d{2}-\d{2}T/);
});

test('provedor rodando sem app vivo usando é marcado sem uso; com consumidor vivo, ou parado, não', () => {
  const provider = { id: 'p', state: 'RUNNING' };
  const consumer = state => ({ id: 'c', state, links: [{ sessionId: 'p' }] });
  assert.equal(withLinkUsers([provider, consumer('STOPPED')]).find(item => item.id === 'p').unused, true);
  assert.equal(withLinkUsers([provider, consumer('RUNNING')]).find(item => item.id === 'p').unused, undefined);
  assert.equal(withLinkUsers([{ ...provider, state: 'STOPPED' }, consumer('STOPPED')]).find(item => item.id === 'p').unused, undefined);
  assert.equal(withLinkUsers([provider]).find(item => item.id === 'p').unused, undefined);
});

test('projeto ligado que precisa iniciar e não está pronto (sem outra versão no ar) recusa com o primeiro bloqueio dele', async t => {
  const { intent, options, root } = await setup(t, { contract: LINK_CONTRACT });
  const provider = await setup(t, { contract: PROVIDER_CONTRACT, shared: root, dir: 'provider' });
  const report = await planSession({ ...intent, links: [{ repositoryId: provider.intent.repositoryId, sourceMode: 'local' }] }, { ...options, portProbe: async () => false });
  const remote = group(report, 'remote');
  assert.equal(remote.status, 'blocked');
  assert.match(remote.message, /não pode iniciar: /);
});

test('dois projetos que atendem o mesmo item de requires são recusados com uma frase clara; provedor com dois ambientes Web pede um só', async t => {
  const { intent, options, root } = await setup(t, { contract: LINK_CONTRACT });
  const first = await setup(t, { contract: PROVIDER_CONTRACT, shared: root, dir: 'first' });
  const second = await setup(t, { contract: PROVIDER_CONTRACT, shared: root, dir: 'second' });
  const report = await planSession({ ...intent, links: [first, second].map(project => ({ repositoryId: project.intent.repositoryId, sourceMode: 'local' })) }, options);
  assert.equal(group(report, 'remote').code, 'REMOTE_LINK_DUPLICATE');
  assertUnreadyReport(report);
  const many = await setup(t, { contract: { ...PROVIDER_CONTRACT, environments: { ...PROVIDER_CONTRACT.environments, qa: { web: { scripts: ['runner:start'] } } } }, shared: root, dir: 'many' });
  const environments = await planSession({ ...intent, links: [{ repositoryId: many.intent.repositoryId, sourceMode: 'local' }] }, options);
  assert.equal(group(environments, 'remote').code, 'REMOTE_LINK_PROVIDER_ENVIRONMENT');
});

test('variável sem valor no Runner não vira pendência: vale a definição do projeto', async t => {
  const { options, intent } = await setup(t, { secret: undefined });
  const missing = await planSession(intent, { ...options, secretBridge: undefined });
  assert.equal(group(missing, 'config').status, 'ok');
  assert.equal(group(missing, 'config').action, undefined);
  assert.equal('missingConfig' in missing, false);
  const drift = await setup(t, { secret: undefined });
  await writeFile(path.join(drift.checkout, 'package.json'), JSON.stringify({ name: 'other-app', version: '1.0.0' }));
  drift.commit();
  const noProfile = await planSession(drift.intent, { ...drift.options, secretBridge: undefined });
  assert.equal(group(noProfile, 'branch').code, 'CONTRACT_DRIFT');
  const dir = path.join(drift.root, 'projects', drift.intent.repositoryId);
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
  const stored = JSON.parse(await readFile(path.join(dir, manifest.configurationContractRef), 'utf8'));
  const field = (name, sensitivity) => ({ name, sensitivity, stages: ['dev'], platforms: ['web'], destination: { kind: 'process-env' }, consumers: ['app.ts:1'], status: 'VERIFIED' });
  await writeFile(path.join(dir, manifest.configurationContractRef), JSON.stringify({ ...stored, status: 'VERIFIED',
    fieldDefinitions: [field('STORED_SECRET', 'secret'), field('STORED_PUBLIC', 'public')] }));
  const stored1 = await planSession(drift.intent, { ...drift.options, secretBridge: undefined });
  assert.equal(group(stored1, 'config').status, 'ok');
  const bridge = { get: async (_scope, key) => key === 'STORED_SECRET' ? 'value' : undefined };
  const stored2 = await planSession(drift.intent, { ...drift.options, secretBridge: bridge });
  assert.equal(group(stored2, 'config').status, 'ok');
  assert.notEqual(stored2.evidence.configDigest, stored1.evidence.configDigest);
  const variable = await setup(t, { contract: VARIABLE_PORT, dir: 'variable' });
  const busy = await planSession(variable.intent, { ...variable.options, portProbe: async () => false });
  assert.match(group(busy, 'port').message, /4201.*4221.*ocupadas.*Pare/);
});

test('token npm não é confundido com acesso e rotação não expõe credencial', async t => {
  const { npmrc, tokenKey, options, intent } = await setup(t);
  const missing = await planSession(intent, options);
  await writeFile(npmrc, `${tokenKey}=fixture-first\n`);
  const present = await planSession(intent, options);
  assert.equal(group(present, 'registry').status, 'warn');
  assert.notEqual(present.preflightFingerprint, missing.preflightFingerprint);
  await writeFile(npmrc, `${tokenKey}=fixture-second\n`);
  const rotated = await planSession(intent, options);
  assert.equal(rotated.preflightFingerprint, present.preflightFingerprint);
  assert.doesNotMatch(JSON.stringify(rotated), /fixture-first|fixture-second/);
});

test('Node não instalado ou versão inválida bloqueia sem acessar a rede', async t => {
  const { options, intent } = await setup(t, { nvmrc: 'lts/*' });
  const { resolveNode } = await import('../../../../../src/contexts/toolchain/infrastructure/node/resolve/resolve-node.mjs');
  const invalid = await planSession(intent, { ...options, runtimeResolver: resolveNode });
  assertUnreadyReport(invalid);
  assert.equal(group(invalid, 'node').code, 'NODE_VERSION_UNRESOLVED');
  const validFixture = await setup(t);
  const missing = await planSession(validFixture.intent, { ...validFixture.options, runtimeResolver: resolveNode });
  // The Runner installs the declared Node when the session starts: it is a warning, not a block.
  const node = group(missing, 'node');
  assert.equal(node.status, 'warn');
  assert.match(node.message, /será instalado ao iniciar/);
  assert.notEqual(group(missing, 'workspace').status, 'blocked');
});

test('segredo sem valor no Runner não bloqueia nem avisa; valor novo altera o digest sem expor valores', async t => {
  const { options, intent } = await setup(t, { secret: undefined });
  const missing = await planSession(intent, { ...options, secretBridge: undefined });
  assert.equal(missing.status, 'READY', JSON.stringify(missing.items));
  assert.equal(group(missing, 'config').status, 'ok');
  const plan = value => planSession(intent, { ...options, secretBridge: { get: async (scope, key) => {
    assert.equal(scope, `${intent.repositoryId}/dev`);
    return key === 'API_KEY' ? value : undefined;
  } } });
  const first = await plan('bridge-value-one'), second = await plan('bridge-value-two');
  assert.equal(first.status, 'READY', JSON.stringify(first.items));
  assert.equal(second.status, 'READY', JSON.stringify(second.items));
  assert.notEqual(first.evidence.configDigest, second.evidence.configDigest);
  assert.notEqual(first.planDigest, second.planDigest);
  assert.doesNotMatch(JSON.stringify(first) + JSON.stringify(second), /bridge-value/);
});

test('ambiente e plataforma não suportados bloqueiam', async t => {
  const { options, intent } = await setup(t);
  const stage = await planSession({ ...intent, stage: 'other' }, options);
  assertUnreadyReport(stage);
  assert.equal(group(stage, 'stage').code, 'STAGE_UNSUPPORTED');
  const platform = await planSession({ ...intent, platform: 'ios' }, { ...options, platform: 'linux' });
  assertUnreadyReport(platform);
  assert.equal(group(platform, 'platform').status, 'blocked');
});

test('alteração de commit ou identidade do pacote invalida inspeção cadastrada', async t => {
  const { checkout, commit, options, intent } = await setup(t);
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'other-app' }));
  commit();
  const report = await planSession(intent, options);
  assertUnreadyReport(report);
  assert.equal(group(report, 'branch').code, 'CONTRACT_DRIFT');
  assert.equal(group(report, 'remote').status, 'pending');
  assert.match(group(report, 'node').message, /Corrija a versão do código/);
  assert.doesNotMatch(group(report, 'stage').message, /Escolha a branch/);
  // Without the chosen code there is no .mobile-runner.json: nothing is judged against the registration.
  for (const id of ['stage', 'platform', 'port']) {
    assert.equal(group(report, id).status, 'pending', id);
    assert.match(group(report, id).message, /^Corrija a versão do código para conferir/, id);
  }
  assert.doesNotMatch(group(report, 'config').message, /script "start"/);
});

const VARIABLE_PORT = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'], port: 4201, args: ['--port', '${PORT}'] } } } };

test('porta ocupada oferece alternativa observada; esgotamento e exceção bloqueiam', async t => {
  const { options, intent } = await setup(t, { contract: VARIABLE_PORT });
  const next = await planSession(intent, { ...options, portProbe: async port => port !== 4201 });
  assert.equal(group(next, 'port').code, 'PORT_IN_USE');
  assert.equal(group(next, 'port').observedPort, 4202);
  assert.equal(group(next, 'port').reserved, false);
  const full = await planSession(intent, { ...options, portProbe: async () => false });
  assertUnreadyReport(full);
  assert.equal(group(full, 'port').code, 'PORT_IN_USE');
  const error = await planSession(intent, { ...options, portProbe: async () => { throw new Error('private-secret=do-not-return'); } });
  assertUnreadyReport(error);
  assert.equal(group(error, 'port').status, 'blocked');
  assert.doesNotMatch(JSON.stringify(error), /private-secret|do-not-return/);
});

test('hash do Runner considera arquivos tracked e untracked, inclusive mudança com mtime preservado', async t => {
  const { checkout, runGit } = await setup(t);
  const baseline = await runnerSourceHash(checkout);
  assert.equal(await runnerSourceHash(checkout), baseline);
  await writeFile(path.join(checkout, 'package.json'), '{"name":"changed"}');
  assert.notEqual(await runnerSourceHash(checkout), baseline);
  runGit('restore', 'package.json');
  await mkdir(path.join(checkout, '.omc'), { recursive: true });
  await writeFile(path.join(checkout, '.omc/state.json'), '{}');
  assert.equal(await runnerSourceHash(checkout), baseline);
  await mkdir(path.join(checkout, 'src'), { recursive: true });
  const source = path.join(checkout, 'src/new-source.mjs');
  await writeFile(source, 'export const value = 1;');
  const added = await runnerSourceHash(checkout), before = await stat(source);
  assert.notEqual(added, baseline);
  await writeFile(source, 'export const value = 2;');
  await utimes(source, before.atime, before.mtime);
  assert.notEqual(await runnerSourceHash(checkout), added);
  await rm(source);
  assert.equal(await runnerSourceHash(checkout), baseline);
});

test('hash instalado usa bytes do ASAR sem depender de Git', async t => {
  const root = await fixture(t), archive = path.join(root, 'app.asar');
  await writeFile(archive, 'packaged-runner-v1');
  const first = createHash('sha256').update('packaged-runner-v1').digest('hex');
  assert.equal(await runnerSourceHash(archive), first);
  await writeFile(archive, 'packaged-runner-v2');
  assert.notEqual(await runnerSourceHash(archive), first);
});

test('preflights repetidos preservam evidência e fingerprint, excluindo tempos de diagnóstico', async t => {
  const { options, intent } = await setup(t);
  const start = performance.now();
  const one = await planSession(intent, options), middle = performance.now();
  const two = await planSession(intent, options), end = performance.now();
  t.diagnostic(`preflight local: primeira=${Math.round(middle - start)}ms; segunda=${Math.round(end - middle)}ms`);
  assert.equal(one.status, 'READY', JSON.stringify(one.items));
  const { timings: firstTimings, ...first } = one, { timings: secondTimings, ...second } = two;
  assert.deepEqual(first, second);
  assert.deepEqual(Object.keys(firstTimings), Object.keys(secondTimings));
});

const VARIANTS = { schemaVersion: 3, environments: { dev: { name: 'Dev' }, extra: {} },
  variants: { azul: { name: 'Azul', environments: { extra: { web: { scripts: ['runner:start'] } } } } } };

test('o ambiente e a variante que o contrato da versão escolhida declara valem sem recadastrar', async t => {
  const { intent, options, checkout, runGit, commit } = await setup(t);
  runGit('checkout', '-q', '-b', 'feat/contrato');
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify(VARIANTS));
  commit();
  const chosen = await planSession({ ...intent, stage: 'extra', variant: 'azul', ref: 'feat/contrato' }, options);
  assert.equal(group(chosen, 'stage').status, 'ok', JSON.stringify(group(chosen, 'stage')));
  assert.equal(group(chosen, 'config').status === 'blocked', false, JSON.stringify(group(chosen, 'config')));
  const registered = await planSession({ ...intent, stage: 'extra' }, options);
  assert.equal(group(registered, 'stage').code, 'STAGE_UNSUPPORTED');
});

test('as opções da Nova sessão vêm do contrato da versão escolhida, com o que cada combinação configura', async t => {
  const { intent, checkout, runGit, commit, root } = await setup(t);
  runGit('checkout', '-q', '-b', 'feat/opcoes');
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify(VARIANTS));
  commit();
  const { sessionOptions } = await import('../../../../../src/contexts/sessions/application/start/session-options.mjs');
  const chosen = await sessionOptions(root, { repositoryId: intent.repositoryId, sourceMode: 'ref', ref: 'feat/opcoes' });
  assert.deepEqual(Object.keys(chosen.stages), ['dev', 'extra']);
  assert.deepEqual(chosen.variants, ['azul']);
  assert.deepEqual(chosen.contract.names, { environments: { dev: 'Dev', extra: 'extra' }, variants: { azul: 'Azul' } });
  assert.equal(chosen.contract.availability.azul.extra.web.available, true);
  assert.equal(chosen.contract.availability.azul.dev.web.available, false);
  assert.match(chosen.contract.availability.azul.dev.web.reason, /não configura Navegador para o ambiente "dev" na variante "azul"/);
  const registered = await sessionOptions(root, { repositoryId: intent.repositoryId, sourceMode: 'ref', ref: 'main' });
  assert.deepEqual(Object.keys(registered.stages), ['dev']);
  assert.equal(chosen.noConfiguration, undefined);
  assert.equal(await sessionOptions(root, { repositoryId: 'local.nao-existe' }), null);
});

test('versão sem arquivo diz que não tem configuração e em quais branches ela existe', async t => {
  const { intent, runGit, commit, root } = await setup(t);
  runGit('checkout', '-q', '-b', 'feat/sem');
  runGit('rm', '-q', '.mobile-runner.json');
  commit();
  const { sessionOptions } = await import('../../../../../src/contexts/sessions/application/start/session-options.mjs');
  const none = await sessionOptions(root, { repositoryId: intent.repositoryId, sourceMode: 'ref', ref: 'feat/sem' });
  assert.equal(none.noConfiguration, true);
  assert.deepEqual([none.stages, none.platforms, none.variants], [{}, {}, []]);
  assert.equal('configuredIn' in none, false);
});

test('um contrato salvo na pasta e ainda não commitado vale na origem local, e a mudança entra no digest', async t => {
  const { intent, options, checkout } = await setup(t);
  const local = { ...intent, sourceMode: 'local', ref: undefined };
  const committed = await planSession(local, options);
  assert.equal(committed.status, 'READY', JSON.stringify(committed.items));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'], port: 4301 } } } }));
  const edited = await planSession(local, options);
  assert.equal(edited.status, 'READY', JSON.stringify(edited.items));
  assert.equal(group(edited, 'port').observedPort, 4301);
  assert.notEqual(edited.planDigest, committed.planDigest);
  assert.equal(group(await planSession(intent, options), 'port').observedPort, 4201, 'a branch continua lendo o commit');
});

test('arquivo do projeto inválido bloqueia citando a linha e a propriedade, sem o valor', async t => {
  const { intent, options, checkout, commit } = await setup(t);
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ ...CONTRACT, run: { web: { command: 'valor-secreto-xyz' } } }));
  commit();
  const report = await planSession(intent, options);
  assert.equal(group(report, 'branch').code, 'PROJECT_CONTRACT_INVALID');
  assert.match(group(report, 'branch').message, /Linha \d+, "run": a propriedade "run" não existe aqui/);
  assert.doesNotMatch(JSON.stringify(report), /valor-secreto-xyz/);
});

test('plataforma que o contrato não configura para a combinação bloqueia dizendo qual', async t => {
  const { intent, options } = await setup(t);
  const report = await planSession({ ...intent, platform: 'ios' }, options);
  assert.equal(group(report, 'branch').code, 'PROJECT_PLATFORM_NOT_CONFIGURED');
  assert.match(group(report, 'branch').message, /não configura iPhone para o ambiente "dev"/);
});

test('script ausente no contrato bloqueia só a branch: Node e stage seguem conferidos com o commit escolhido', async t => {
  const { intent, options } = await setup(t, { contract: { ...CONTRACT, environments: { dev: { web: { scripts: ['nao-existe', 'runner:start'] } } } } });
  const report = await planSession(intent, options);
  assert.equal(group(report, 'branch').code, 'PIPELINE_SCRIPT_MISSING');
  assert.match(group(report, 'branch').message, /"nao-existe"/);
  assert.equal(group(report, 'node').status, 'ok', JSON.stringify(group(report, 'node')));
  assert.doesNotMatch(group(report, 'stage').message ?? '', /Escolha a branch/);
});

test('o script de instalação que o package.json não tem também bloqueia', async t => {
  const { intent, options } = await setup(t, { contract: { ...CONTRACT, install: 'install:ci' } });
  const report = await planSession(intent, options);
  assert.equal(group(report, 'branch').code, 'PIPELINE_SCRIPT_MISSING');
  assert.match(group(report, 'branch').message, /"install:ci"/);
});

test('o plano mostra os scripts com a porta da sessão já trocada', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:prep', 'runner:start'], port: 4301, args: ['--port', '${PORT}'] } } } };
  const { checkout, commit, intent, options } = await setup(t, { contract });
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.0.0', scripts: { 'runner:start': 'ng serve', 'runner:prep': 'node prep' } }));
  commit();
  const report = await planSession(intent, options);
  assert.equal(group(report, 'branch').status, 'ok', JSON.stringify(group(report, 'branch')));
  assert.deepEqual(report.pipeline, { steps: ['npm run runner:prep'], start: 'npm run runner:start -- --port 4301' });
  const busy = await planSession(intent, { ...options, portProbe: async port => port !== 4301 });
  assert.equal(busy.pipeline.start, 'npm run runner:start -- --port 4302');
});

test('a tabela por variante confere o script da variante certa', async t => {
  const contract = { schemaVersion: 3, environments: { dev: {} }, variants: {
    carrinho: { environments: { dev: { web: { scripts: ['runner:start'] } } } },
    loja: { environments: { dev: { web: { scripts: ['runner:loja'] } } } } } };
  const { intent, options } = await setup(t, { contract });
  const carrinho = await planSession({ ...intent, variant: 'carrinho' }, options);
  assert.equal(group(carrinho, 'branch').status, 'ok', JSON.stringify(group(carrinho, 'branch')));
  assert.equal(carrinho.pipeline.start, 'npm run runner:start');
  const loja = await planSession({ ...intent, variant: 'loja' }, options);
  assert.equal(group(loja, 'branch').code, 'PIPELINE_SCRIPT_MISSING');
  assert.match(group(loja, 'branch').message, /runner:loja/);
});

test('instalar o app não liga outros projetos; Testar uma branch e Desenvolver ligam no celular, da pasta ou de uma branch', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] } } },
    requires: [{ name: 'remote:example', variable: 'LINK_URL' }], variables: [] };
  const { intent, options } = await setup(t, { contract });
  const links = [{ repositoryId: 'outro-projeto', sourceMode: 'ref', ref: 'main' }];
  const installing = await planSession({ ...intent, platform: 'android', links }, { ...options, install: true });
  assert.equal(group(installing, 'remote').code, 'INSTALL_LINKS_UNSUPPORTED');
  assert.equal(group(installing, 'remote').message, errorMessages.INSTALL_LINKS_UNSUPPORTED);
  for (const sourceMode of ['ref', 'local']) {
    const session = await planSession({ ...intent, sourceMode, ...(sourceMode === 'ref' ? {} : { ref: undefined }), platform: 'android', links }, options);
    assert.notEqual(group(session, 'remote').code, 'INSTALL_LINKS_UNSUPPORTED', sourceMode);
  }
});

test('Testar uma branch no celular exige aparelho e porta como Desenvolver; instalar o app não exige a porta do servidor', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const none = { ...options, deviceList: async () => [], toolProbes: { java: async () => ({ home: '/j', major: 21 }), jdk: async () => ({ home: '/j', major: 21 }) } };
  const testing = await planSession({ ...intent, platform: 'android' }, none);
  assert.equal(group(testing, 'platform').code, 'DEVICE_UNREACHABLE');
  assert.match(group(testing, 'platform').message, /Nenhum aparelho disponível.*o app busca as telas no Runner/);
  const installing = await planSession({ ...intent, platform: 'android', install: true }, none);
  assert.equal(group(installing, 'platform').status, 'warn');
  const busy = { ...options, portProbe: async () => false, deviceList: async () => [] };
  assert.equal(group(await planSession({ ...intent, platform: 'android' }, busy), 'port').code, 'PORT_IN_USE');
  assert.equal(group(await planSession({ ...intent, platform: 'android', install: true }, busy), 'port').message, 'Não precisa de porta local.');
});

test('sem servidor web para o mesmo ambiente, o Live Reload nativo só avisa: o app vai empacotado', async t => {
  const contract = { ...CONTRACT, environments: { dev: { android: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const report = await planSession({ ...intent, platform: 'android', sourceMode: 'local', ref: undefined }, options);
  assert.equal(group(report, 'stage').code, 'LIVE_RELOAD_PROFILE_REQUIRED');
  assert.equal(group(report, 'stage').status, 'warn');
  assert.match(group(report, 'stage').message, /empacotado, sem Live Reload/);
});

test('variável com escopo de plataforma sem valor não pesa em nenhuma plataforma', async t => {
  const contract = { schemaVersion: 3, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] } } },
    variables: [{ name: 'DYNATRACE_KEY', platforms: ['android', 'ios'] }] };
  const { intent, options } = await setup(t, { contract });
  const web = await planSession(intent, { ...options, secretBridge: undefined });
  const android = await planSession({ ...intent, platform: 'android' }, { ...options, secretBridge: undefined });
  assert.equal(group(web, 'config').status, 'ok');
  assert.equal(group(android, 'config').status, 'ok');
});

test('cópia do Runner sem Git diz o motivo em vez de uma falha genérica', async t => {
  const copy = await fixture(t);
  await writeFile(path.join(copy, 'package.json'), '{"name":"runner-copy"}');
  await assert.rejects(runnerSourceHash(copy), { code: 'RUNNER_SOURCE_UNVERIFIABLE' });
});

test('Android configurado no contrato confia nos scripts do projeto para gerar a pasta nativa', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const report = await planSession({ ...intent, platform: 'android' }, options);
  assert.notEqual(group(report, 'platform').code, 'NATIVE_PROJECT_MISSING');
});

test('Java lento para responder é aviso no resultado: aparelhos, imagem e demais conferências continuam rodando', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const slow = { java: async () => ({ slow: true }), xcode: async () => ({ ok: true, version: '16' }) };
  const plan = (targets, extra = {}) => planSession({ ...intent, platform: 'android', ...extra }, { ...options, toolProbes: slow, deviceList: async () => targets });
  const blocked = group(await plan([{ id: 'emulator-5554', name: 'Pixel', state: 'UNAUTHORIZED' }]), 'platform');
  assert.equal(blocked.code, 'DEVICE_NOT_READY', 'o problema do aparelho aparece apesar do Java lento');
  const imageMissing = group(await plan([{ id: 'avd:x', name: 'x', state: 'IMAGE_MISSING' }]), 'platform');
  assert.equal(imageMissing.code, 'AVD_IMAGE_MISSING');
  const ready = group(await plan([{ id: 'avd:pixel', name: 'Pixel', state: 'BOOTABLE' }], { sourceMode: 'ref', ref: 'main' }), 'platform');
  assert.equal(ready.status, 'warn');
  assert.match(ready.message, /Instala e abre em Pixel.*demorou para responder/);
});

test('Automático só com aparelho físico: o plano diz que ele só vale escolhido, como o início o recusaria; escolhido, segue', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const phone = { id: 'R58M123ABC', name: 'Galaxy', state: 'ATTACHED', physical: true };
  const plan = extra => planSession({ ...intent, platform: 'android', ...extra }, { ...options, toolProbes: { java: async () => ({ home: '/j', major: 21 }), xcode: async () => ({ ok: true, version: '16' }) }, deviceList: async () => [phone] });
  const auto = group(await plan({}), 'platform');
  assert.equal(auto.status, 'blocked');
  assert.match(auto.message, /só é usado quando você o escolhe/);
  assert.match(group(await plan({ device: phone.id }), 'platform').message, /Instala e abre em Galaxy/);
});

test('iPhone físico desconectado ou inalcançável bloqueia o plano como o Android offline, antes do build', { skip: process.platform !== 'darwin' && 'só no macOS' }, async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, ios: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  for (const state of ['DISCONNECTED', 'UNAVAILABLE']) {
    const phone = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone', state, physical: true };
    const platform = group(await planSession({ ...intent, platform: 'ios', device: phone.id }, { ...options, toolProbes: { java: async () => ({ home: '/j', major: 21 }), xcode: async () => ({ ok: true, version: '26.1' }) }, deviceList: async () => [phone] }), 'platform');
    assert.equal(platform.code, 'DEVICE_UNREACHABLE');
  }
});

test('app nativo com Live Reload e porta fixa do servidor web: o plano avisa a porta ocupada, como o início', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'], port: 4201 }, android: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const busy = group(await planSession({ ...intent, platform: 'android', sourceMode: 'local', ref: undefined }, { ...options, portProbe: async () => false }), 'port');
  assert.equal(busy.code, 'PORT_IN_USE');
  assert.equal(group(await planSession({ ...intent, platform: 'android', sourceMode: 'ref', ref: 'main' }, { ...options, portProbe: async () => false }), 'port').code, 'PORT_IN_USE');
  assert.equal(group(await planSession({ ...intent, platform: 'android', sourceMode: 'ref', ref: 'main', install: true }, { ...options, portProbe: async () => false }), 'port').status, 'ok');
});

test('plano pedido com fresh esquece as respostas guardadas de Java e Xcode ("Verificar de novo" e foco da janela)', async t => {
  const { forgetToolProbes, javaProbe } = await import('../../../../../src/contexts/toolchain/infrastructure/environment/tools/tool-probes.mjs');
  const { intent, options } = await setup(t);
  forgetToolProbes();
  let asked = 0;
  const java = async () => { asked += 1; const found = { home: '/j', major: 21, source: 'PATH' }; return { answers: [found], picked: found }; };
  await javaProbe(java); await javaProbe(java);
  assert.equal(asked, 1);
  await planSession({ ...intent, fresh: true }, options);
  await javaProbe(java);
  assert.equal(asked, 2);
  forgetToolProbes();
});

test('Java e Xcode são perguntados de verdade: Java que não roda oferece instalar; Xcode sem termos ou sem seleção diz o que fazer, sem botão', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] }, ios: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options } = await setup(t, { contract });
  const noJava = group(await planSession({ ...intent, platform: 'android' }, { ...options, toolProbes: { java: async () => null, xcode: async () => ({ ok: true, version: '16' }) } }), 'platform');
  assert.equal(noJava.code, 'TOOLCHAIN_MISSING');
  assert.deepEqual(noJava.action, { kind: 'install-tool', installId: 'jdk', label: 'Instalar Java', version: '21' });
  for (const [reason, code] of [['LICENSE', 'XCODE_LICENSE_REQUIRED'], ['NOT_SELECTED', 'XCODE_NOT_SELECTED'], ['MISSING', 'XCODE_REQUIRED']]) {
    const item = group(await planSession({ ...intent, platform: 'ios' }, { ...options, platform: 'darwin', toolProbes: { java: async () => ({ home: '/j', major: 21 }), xcode: async () => ({ ok: false, reason }) } }), 'platform');
    assert.equal(item.code, code);
    assert.equal(item.action, undefined);
  }
});

test('o plano avisa, sem bloquear, o Java que será instalado e a conta Apple que falta; o Simulador não pede conta', async t => {
  const contract = { ...CONTRACT, environments: { dev: { web: { scripts: ['runner:start'] }, android: { scripts: ['runner:start'] }, ios: { scripts: ['runner:start'] } } }, variables: [] };
  const { intent, options: base } = await setup(t, { contract });
  const options = { ...base, deviceList: async () => [{ id: 'avd:Example', name: 'Example', state: 'STOPPED', physical: false }] };
  const probes = { java: async () => ({ home: '/j', major: 17 }), xcode: async () => ({ ok: true, version: '26.1' }), jdk: async () => null, signing: async () => ({ signedIn: false, teams: [] }) };
  const android = group(await planSession({ ...intent, platform: 'android' }, { ...options, toolProbes: probes }), 'platform');
  assert.notEqual(android.status, 'blocked', JSON.stringify(android));
  assert.deepEqual([android.status, android.notices.map(notice => [notice.code, notice.severity])], ['ok', [['JAVA_PROJECT_VERSION', 'info']]]);
  assert.match(android.notices[0].message, /O Java 21, que este projeto pede, será instalado ao iniciar/);
  const ready = group(await planSession({ ...intent, platform: 'android' }, { ...options, toolProbes: { ...probes, jdk: async () => ({ home: '/j', major: 21 }) } }), 'platform');
  assert.equal(ready.notices, undefined, 'sem nada a dizer, nada aparece');
});

test('app empacotado sem pasta profiles confere o próprio código pela proveniência', async t => {
  const app = path.join(await fixture(t), 'app.asar');
  await mkdir(path.join(app, 'src'), { recursive: true });
  await mkdir(path.join(app, 'dist'), { recursive: true });
  await writeFile(path.join(app, 'package.json'), '{"name":"mobile-runner"}');
  await writeFile(path.join(app, 'src/a.mjs'), 'export {};');
  await writeFile(path.join(app, 'dist/provenance.json'), JSON.stringify({ schemaVersion: 1, distributionType: 'mobile-runner', runnerSourceHash: 'a'.repeat(64) }));
  assert.match(await runnerSourceHash(app), /^[a-f0-9]{64}$/);
});

test('porta fixa ocupada nunca é trocada: bloqueia e mostra quem a usa', async t => {
  const { options, intent } = await setup(t);
  const owners = { runner: { pid: 700, name: 'node', starters: [700] }, outside: { pid: 812, name: 'python3', starters: [812] } };
  const sessions = [{ id: 's-1', state: 'RUNNING', repositoryId: intent.repositoryId, processOwner: { pid: 700 } }];
  const plan = async owner => group(await planSession(intent, { ...options, portProbe: async port => port !== 4201,
    portConflict: (root, port) => fixedPortConflict(root, port, { ownerOf: async () => owner, sessionsOf: async () => sessions }) }), 'port');

  const own = await plan(owners.runner);
  assert.equal(own.status, 'blocked');
  assert.equal(own.code, 'PORT_IN_USE');
  assert.equal(own.observedPort, undefined);
  assert.match(own.message, /A porta 4201 está ocupada pela sessão de /);
  assert.deepEqual(own.action, { kind: 'stop-session', sessionId: 's-1', label: 'Parar sessão' });

  const outside = await plan(owners.outside);
  assert.equal(outside.message, 'A porta 4201 está ocupada por python3.');
  assert.deepEqual(outside.action, { kind: 'stop-port-owner', port: 4201, pid: 812, label: 'Encerrar processo' });

  const unknown = await plan(null);
  assert.equal(unknown.status, 'blocked');
  assert.equal(unknown.action, undefined);
  assert.match(unknown.message, /A porta 4201 está ocupada por outro programa/);
});

test('porta fixa livre fica ok e comando com ${PORT} mantém a busca pela porta seguinte', async t => {
  const fixed = await setup(t);
  assert.equal(group(await planSession(fixed.intent, fixed.options), 'port').status, 'ok');
  const variable = await setup(t, { contract: VARIABLE_PORT, dir: 'variable' });
  const next = group(await planSession(variable.intent, { ...variable.options, portProbe: async port => port !== 4201 }), 'port');
  assert.equal(next.status, 'warn');
  assert.equal(next.observedPort, 4202);
  assert.equal(next.action, undefined);
});

async function withRemote(t, name) {
  const s = await setup(t, { dir: name });
  const git = await resolveBinary('git');
  const sh = (cwd, ...args) => execFileSync(git, ['-C', cwd, ...args], { encoding: 'utf8', timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
  const remote = path.join(s.root, `${name}-remote.git`);
  execFileSync(git, ['init', '-q', '--bare', '-b', 'main', remote]);
  s.runGit('remote', 'add', 'origin', remote);
  s.runGit('push', '-q', 'origin', 'main');
  s.runGit('fetch', '-q', 'origin');
  const other = path.join(s.root, `${name}-other`);
  execFileSync(git, ['clone', '-q', remote, other]);
  const commitIn = async (cwd, file) => {
    await writeFile(path.join(cwd, file), file);
    sh(cwd, 'add', '-A'); sh(cwd, '-c', 'user.name=Fixture', '-c', 'user.email=f@example.invalid', 'commit', '-qm', file);
  };
  return { ...s, remote, other, sh, commitIn };
}

test('branch com local e remota divergentes avisa com os commits e roda com a local, sem perguntar', async t => {
  const s = await withRemote(t, 'diverged');
  await s.commitIn(s.other, 'remota.txt'); s.sh(s.other, 'push', '-q', 'origin', 'main');
  await s.commitIn(s.checkout, 'local.txt');
  const branch = group(await planSession(s.intent, s.options), 'branch');
  assert.equal(branch.status, 'warn');
  assert.equal(branch.actions, undefined);
  assert.match(branch.message, /A branch local está 1 commit à frente e 1 commit atrás do remoto; vou usar a local\./);
});

test('sem acesso ao remoto, a branch já baixada roda e o aviso diz qual versão, de quando, e o que fazer', async t => {
  const s = await withRemote(t, 'offline');
  s.runGit('remote', 'set-url', 'origin', path.join(s.root, 'nao-existe.git'));
  const branch = group(await planSession(s.intent, s.options), 'branch');
  assert.equal(branch.status, 'warn');
  assert.equal(branch.code, 'BRANCH_REMOTE_UNREACHABLE');
  assert.match(branch.message, new RegExp(`^Não foi possível atualizar a main do servidor \\(a busca falhou\\)\\. Vai rodar a última versão baixada: ${s.sha.slice(0, 7)}, de \\d{2}/\\d{2}/\\d{4} às \\d{2}:\\d{2}\\. Para tentar a mais recente, clique em Verificar\\.$`));
});

test('sem acesso ao remoto e sem a branch na máquina, o plano bloqueia com a causa e a ação, sem cópia local para usar', async t => {
  const s = await withRemote(t, 'offline-missing');
  s.runGit('remote', 'set-url', 'origin', path.join(s.root, 'nao-existe.git'));
  const branch = group(await planSession({ ...s.intent, ref: 'feature/nunca-baixada' }, s.options), 'branch');
  assert.equal(branch.status, 'blocked');
  assert.equal(branch.code, 'BRANCH_REMOTE_UNREACHABLE');
  assert.equal(branch.message, 'Não foi possível buscar esta versão no servidor do repositório. Confira a internet e, se o repositório só abre na rede da empresa, a VPN. Depois clique em Verificar.');
});

test('a versão que só existe no espelho do Runner passa em Dependências: o plano lê a árvore dela no espelho, não na pasta', async t => {
  const s = await withRemote(t, 'mirror-only');
  await s.commitIn(s.other, 'remota.txt'); s.sh(s.other, 'push', '-q', 'origin', 'main');
  const report = await planSession(s.intent, s.options);
  const remoteSha = s.sh(s.other, 'rev-parse', 'HEAD');
  assert.equal(report.evidence.commitSha, remoteSha);
  assert.throws(() => s.runGit('cat-file', '-e', `${remoteSha}^{commit}`));
  assert.equal(group(report, 'workspace').code, undefined, JSON.stringify(group(report, 'workspace')));
  assert.notEqual(group(report, 'workspace').status, 'blocked');
});

test('um código conhecido mostra a frase do catálogo, com causa e ação, e não um "tente de novo" genérico', async t => {
  const s = await setup(t);
  const branch = group(await planSession({ ...s.intent, ref: 'a..b' }, s.options), 'branch');
  assert.equal(branch.code, 'GIT_REF_INVALID');
  assert.equal(branch.message, errorMessages.GIT_REF_INVALID);
  assert.doesNotMatch(branch.message, /Tente de novo/);
});

test('pouco espaço para o build nativo: o Runner libera o que pode refazer e depois só avisa, com a conta e a ação; bloqueia só abaixo do mínimo absoluto', async t => {
  const { intent, options } = await setup(t);
  const GIB = 1024 ** 3;
  let free = 3.5 * GIB, pruned = 0;
  const disk = async () => ({ bavail: free, bsize: 1 });
  const native = { ...intent, platform: 'android' };
  const report = await planSession(native, { ...options, diskStat: disk, pruneSafe: async () => { pruned += 1; free = 4.5 * GIB; return { bytesFreed: 1 * GIB }; } });
  const item = group(report, 'disk');
  assert.equal(pruned, 1);
  assert.equal(item.status, 'warn');
  assert.equal(item.code, 'DISK_BUDGET_INSUFFICIENT');
  assert.match(item.message, /Há 4,5 GB livres.*5 GB.*Liberei 1 GB.*Liberar espaço/);
  free = 2 * GIB;
  const critical = group(await planSession(native, { ...options, diskStat: disk, pruneSafe: async () => ({ bytesFreed: 0 }) }), 'disk');
  assert.equal(critical.status, 'blocked');
  assert.equal(critical.code, 'DISK_SPACE_CRITICAL');
  assert.match(critical.message, /2 GB/);
});

test('disco: um limite e uma fonte, com os GB livres reais, igual ao do doutor', async t => {
  const { intent, options } = await setup(t);
  const { diskItem } = await import('../../../../../src/contexts/prerequisites/application/checks/doctor.mjs');
  const GIB = 1024 ** 3;
  for (const free of [12 * GIB, 20 * GIB]) {
    const item = group(await planSession(intent, { ...options, diskStat: async () => ({ bavail: free, bsize: 1 }) }), 'disk');
    assert.equal(item.message, diskItem(free).message);
  }
  assert.equal(group(await planSession(intent, { ...options, diskStat: async () => ({ bavail: 12 * GIB, bsize: 1 }) }), 'disk').message.includes('10 GB'), false);
});

test('aviso de VPN só vale para iPhone de verdade em Live Reload: todo Android passa pelo adb reverse', () => {
  const phone = { id: '00008110-000A', physical: true }, usb = { id: 'R58M123ABC', physical: true }, wifi = { id: '192.168.0.9:5555', physical: true };
  assert.equal(reachesMacOverLan({ platform: 'ios' }, phone), true);
  assert.equal(reachesMacOverLan({ platform: 'ios', install: true }, phone), false);
  assert.equal(reachesMacOverLan({ platform: 'web' }, phone), false);
  assert.equal(reachesMacOverLan({ platform: 'android' }, usb), false);
  assert.equal(reachesMacOverLan({ platform: 'android' }, wifi), false);
  assert.equal(reachesMacOverLan({ platform: 'android' }, { id: 'emulator-5554', physical: false }), false);
});

const liveSession = async (root, intent, fields = {}) => {
  const session = await createSession(root);
  await writeFile(path.join(session.root, 'session.json'), JSON.stringify({ ...session.state, state: 'RUNNING', repositoryId: intent.repositoryId, stage: intent.stage, platform: intent.platform, variant: intent.variant ?? '', intent: { ...intent }, ...fields }));
  return session.state.id;
};

test('sessão idêntica a uma em andamento: o plano diz qual é, e outro ambiente, outra versão, outra variante ou uma já parada seguem livres', async t => {
  const { intent, options, root } = await setup(t);
  assert.equal((await planSession(intent, options)).running, null);
  const id = await liveSession(root, intent);
  assert.deepEqual((await planSession(intent, options)).running, { id, state: 'RUNNING' });
  assert.equal((await planSession({ ...intent, stage: 'staging' }, options)).running, null, 'outro ambiente');
  assert.equal((await planSession({ ...intent, sourceMode: 'local', ref: undefined }, options)).running, null, 'outra versão: a pasta local');
  assert.equal((await planSession({ ...intent, ref: 'develop' }, options)).running, null, 'outra branch');
  assert.equal((await planSession({ ...intent, variant: 'b' }, options)).running, null, 'outra variante');
  assert.equal((await planSession({ ...intent, platform: 'android' }, options)).running, null, 'outra plataforma');
  assert.equal(await findIdenticalSession(root, { ...intent, links: [{ repositoryId: 'outro', sourceMode: 'local' }] }), null, 'outro projeto ligado');
  await writeFile(path.join(root, 'sessions', id, 'session.json'), JSON.stringify({ ...JSON.parse(await readFile(path.join(root, 'sessions', id, 'session.json'), 'utf8')), state: 'STOPPED' }));
  assert.equal((await planSession(intent, options)).running, null, 'a sessão parou');
});

test('sessão idêntica em aparelho: o mesmo aparelho é a mesma sessão, também no Automático; outro aparelho segue livre, em paralelo', async t => {
  const { intent: web, root } = await setup(t);
  const intent = { ...web, platform: 'android', sourceMode: 'local', ref: undefined };
  const targets = [{ id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED' }, { id: 'emulator-5556', name: 'Tablet 10', state: 'ATTACHED' }];
  const deviceList = async () => targets;
  // O estado guarda o aparelho como { id, name, os }, e a identidade é o id, nunca o nome.
  const id = await liveSession(root, intent, { device: { id: 'emulator-5554', name: 'Pixel 8', os: 'Android 15' }, intent: { ...intent, device: 'emulator-5554' } });
  const auto = await liveSession(root, intent, { device: { id: 'emulator-5556', name: 'Pixel 8', os: 'Android 15' }, intent });
  assert.deepEqual(await findIdenticalSession(root, { ...intent, device: 'emulator-5556' }, { deviceList }), { id: auto, state: 'RUNNING' }, 'dois aparelhos com o mesmo nome são aparelhos diferentes');
  assert.deepEqual(await findIdenticalSession(root, { ...intent, device: 'emulator-5554' }, { deviceList }), { id, state: 'RUNNING' });
  assert.deepEqual(await findIdenticalSession(root, intent, { deviceList }), { id, state: 'RUNNING' }, 'Automático escolhe o Pixel 8, que já tem a sessão');
  assert.equal(await findIdenticalSession(root, { ...intent, device: 'emulator-5558' }, { deviceList: async () => [...targets, { id: 'emulator-5558', name: 'Pixel 8', state: 'ATTACHED' }] }), null, 'outro aparelho com o mesmo nome');
  assert.equal(await findIdenticalSession(root, intent, { deviceList: async () => [{ id: 'emulator-5560', name: 'Tablet 10', state: 'ATTACHED' }] }), null, 'Automático cai em outro aparelho');
});

test('sessão idêntica: o Automático nunca é o aparelho físico, a mesma regra do início', async t => {
  const { intent: web, root } = await setup(t);
  const intent = { ...web, platform: 'android', sourceMode: 'local', ref: undefined };
  const phone = { id: 'R58M123ABC', name: 'Galaxy', state: 'ATTACHED', physical: true };
  const emulator = { id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED' };
  await liveSession(root, intent, { device: { id: phone.id, name: phone.name }, intent: { ...intent, device: phone.id } });
  assert.equal(await findIdenticalSession(root, intent, { deviceList: async () => [phone] }), null, 'só há o físico: o Automático não o escolhe');
  assert.equal(await findIdenticalSession(root, intent, { deviceList: async () => [phone, emulator] }), null, 'com um virtual, o Automático é o virtual');
  assert.ok(await findIdenticalSession(root, { ...intent, device: phone.id }, { deviceList: async () => [phone] }), 'escolhido, o físico é o mesmo');
});

test('sessão idêntica: só com o mesmo commit (a branch que andou é uma sessão nova) e o mesmo perfil do Android', async t => {
  const { intent, options, root, sha, checkout, commit } = await setup(t);
  const id = await liveSession(root, intent, { commitSha: sha });
  assert.deepEqual((await planSession(intent, options)).running, { id, state: 'RUNNING' });
  await writeFile(path.join(checkout, 'novo.txt'), 'x');
  commit();
  assert.equal((await planSession(intent, options)).running, null, 'o plano: a branch ganhou um commit');
  assert.equal(await findIdenticalSession(root, intent), null, 'sem o plano, o commit sai da própria branch');
  assert.equal((await findIdenticalSession(root, intent, { commitSha: sha }))?.id, id, 'o commit da sessão é o pedido');
  const android = { ...intent, platform: 'android', sourceMode: 'local', ref: undefined };
  const work = await liveSession(root, android, { commitSha: sha, device: { id: 'emulator-5554', name: 'Pixel 8' }, intent: { ...android, device: 'emulator-5554', androidUser: 'work' } });
  const deviceList = async () => [{ id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED' }];
  const asked = { ...android, device: 'emulator-5554', androidUser: 'work' };
  assert.equal((await findIdenticalSession(root, asked, { deviceList, commitSha: sha }))?.id, work);
  assert.equal(await findIdenticalSession(root, { ...asked, androidUser: undefined }, { deviceList, commitSha: sha }), null, 'o perfil pessoal é outra sessão');
});

test('sessão idêntica: uma ainda sendo aceita (fora do disco) e o estado vivo do coordinator contam', async t => {
  const { intent, root } = await setup(t);
  const accepted = { id: 'aceita', state: 'STARTING', repositoryId: intent.repositoryId, stage: intent.stage, platform: intent.platform, variant: '', intent };
  assert.deepEqual(await findIdenticalSession(root, intent, { also: [accepted] }), { id: 'aceita', state: 'STARTING' });
  assert.equal(await findIdenticalSession(root, { ...intent, stage: 'staging' }, { also: [accepted] }), null);
  const stopped = await liveSession(root, intent, { state: 'STOPPED' });
  assert.equal(await findIdenticalSession(root, intent), null, 'parada no disco');
  assert.deepEqual(await findIdenticalSession(root, intent, { liveState: id => id === stopped ? 'RUNNING' : undefined }), { id: stopped, state: 'RUNNING' }, 'o coordinator ainda a tem viva');
});

test('aparelho com identificador inválido é recusado com motivo, nunca descartado em silêncio', async t => {
  const { intent, options } = await setup(t);
  await assert.rejects(planSession({ ...intent, device: 'Pixel 8 (emulador)' }, options), { code: 'COMMAND_INVALID' });
  await assert.rejects(planSession({ ...intent, device: 'a b' }, options), error => error.code === 'COMMAND_INVALID' && error.details?.field === 'device');
  for (const device of ['192.168.0.5:5555', '9F2C1E7A-4B3D-4C8E-9A10-0123456789AB', 'emulator-5554', '', null, undefined]) await assert.doesNotReject(planSession({ ...intent, device }, options), String(device));
});

test('a versão com o package.json de outro pacote é bloqueada e diz os dois nomes', async t => {
  const { checkout, runGit, commit, intent, options } = await setup(t);
  runGit('checkout', '-qb', 'outro');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'outro-pacote', version: '2.0.0', scripts: { 'runner:start': 'ng serve' } }));
  commit();
  const report = await planSession({ ...intent, ref: 'outro' }, options);
  const drift = report.items.find(item => item.code === 'CONTRACT_DRIFT');
  assert.match(drift?.message ?? '', /package\.json de outro-pacote, mas a pasta cadastrada é do projeto example-app/, JSON.stringify(report.items));
});
