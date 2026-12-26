import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { linkableProjects } from '../../../../../src/contexts/sessions/application/links/linkable-projects.mjs';
import { resolveLinks, runningProvider } from '../../../../../src/contexts/sessions/application/links/project-links.mjs';
import { createSession, listSessions } from '../../../../../src/contexts/sessions/application/store/session-store.mjs';
import { checkedAlsoStop, withLinkUsers } from '../../../../../src/contexts/sessions/application/links/session-links.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const web = { dev: { web: { scripts: ['start'] } } };
async function registerIn(root, name, contract) {
  const git = await resolveBinary('git');
  const checkout = path.join(root, name);
  await mkdir(checkout);
  const runGit = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8', timeout: 20000 }).trim();
  runGit('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name, version: '1.0.0', scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, '.nvmrc'), '20.11.1');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: web, ...contract }));
  runGit('add', '-A');
  runGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  runGit('branch', '-M', 'main');
  return { repository: await addRepository(checkout, root), sha: runGit('rev-parse', 'HEAD') };
}
const catalog = { name: 'remote:catalog', variable: 'CATALOG_URL' };
const announce = async (root, producer, state, extra = {}) => {
  const session = await createSession(root);
  await writeFile(path.join(session.root, 'session.json'), JSON.stringify({ ...session.state, state, stage: 'dev', remoteUrl: 'http://127.0.0.1:4201/remoteEntry.js', repositoryId: producer.repository.id, commitSha: producer.sha, ...extra }));
  return session.state.id;
};

test('"Projetos ligados" oferece, por item de requires, os projetos cadastrados que o provêm, sem nada rodando', async t => {
  const root = await fixture(t);
  const producer = await registerIn(root, 'producer', { provides: { name: 'remote:catalog', path: '/remoteEntry.js', label: 'Catálogo' } });
  const consumer = await registerIn(root, 'consumer', { requires: [catalog, { name: 'remote:nobody', variable: 'NOBODY_URL' }] });
  const stranger = await registerIn(root, 'stranger', { requires: [{ name: 'remote:other', variable: 'OTHER_URL' }] });
  const ask = project => linkableProjects(root, { repositoryId: project.repository.id, stage: 'dev', sourceMode: 'ref', ref: 'main' });
  const rows = await ask(consumer);
  assert.deepEqual(rows.map(row => [row.name, row.variable, row.providers.map(item => [item.repositoryId, item.label, item.startable, item.running])]),
    [['remote:catalog', 'CATALOG_URL', [[producer.repository.id, 'Catálogo', true, []]]]]);
  assert.deepEqual(await ask(stranger), []);
  assert.deepEqual(await ask(producer), []);
  const id = await announce(root, producer, 'RUNNING');
  assert.equal((await ask(consumer))[0].providers[0].running[0].id, id);
  assert.deepEqual([(await ask(consumer))[0].providers[0].current, (await ask(consumer))[0].providers[0].running[0].version], [{ branch: 'main', changes: 0 }, { sourceMode: 'local' }]);
  await announce(root, producer, 'STOPPED');
  assert.equal((await runningProvider(root, producer.repository.id)).id, id);
});

test('resolveLinks liga cada projeto ao seu item de requires e recusa o que não serve', async t => {
  const root = await fixture(t);
  const producer = await registerIn(root, 'producer', { provides: { name: 'remote:catalog', path: '/remoteEntry.js' } });
  const twin = await registerIn(root, 'twin', { provides: { name: 'remote:catalog', path: '/remoteEntry.js' } });
  const two = await registerIn(root, 'two', { environments: { dev: { web: { scripts: ['start'] } }, qa: { web: { scripts: ['start'] } } }, provides: { name: 'remote:two', path: '/remoteEntry.js' } });
  const stranger = await registerIn(root, 'stranger', {});
  const host = { requires: [catalog, { name: 'remote:two', variable: 'TWO_URL' }] };
  const local = project => ({ repositoryId: project.repository.id, sourceMode: 'local' });
  const links = await resolveLinks(root, { requires: [catalog] }, [local(producer)], 'host');
  assert.deepEqual(links.map(link => [link.repository.id, link.input.variable, link.web.environment, link.running]), [[producer.repository.id, 'CATALOG_URL', 'dev', undefined]]);
  await assert.rejects(resolveLinks(root, { requires: [catalog] }, [local(producer), local(twin)], 'host'), { code: 'REMOTE_LINK_DUPLICATE' });
  await assert.rejects(resolveLinks(root, host, [local(stranger)], 'host'), { code: 'REMOTE_LINK_UNVERIFIED' });
  await assert.rejects(resolveLinks(root, host, [{ repositoryId: 'desconhecido', sourceMode: 'local' }], 'host'), { code: 'REMOTE_LINK_UNVERIFIED' });
  await assert.rejects(resolveLinks(root, host, [local(two)], 'host'), { code: 'REMOTE_LINK_PROVIDER_ENVIRONMENT' });
  assert.deepEqual(await resolveLinks(root, host, [], 'host'), []);
});

test('o contrato do provedor é lido na versão escolhida: só na branch, a pasta não serve', async t => {
  const root = await fixture(t);
  const producer = await registerIn(root, 'producer', {});
  const checkout = path.join(root, 'producer');
  const git = await resolveBinary('git');
  const runGit = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8', timeout: 20000 }).trim();
  runGit('checkout', '-qb', 'feat/x');
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: web, provides: { name: 'remote:catalog', path: '/remoteEntry.js' } }));
  runGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qam', 'provides');
  runGit('checkout', '-q', 'main');
  const document = { requires: [catalog] };
  const id = producer.repository.id;
  const [resolved] = await resolveLinks(root, document, [{ repositoryId: id, sourceMode: 'ref', ref: 'feat/x' }], 'host');
  assert.deepEqual([resolved.repository.id, resolved.version], [id, { sourceMode: 'ref', ref: 'feat/x' }]);
  await assert.rejects(resolveLinks(root, document, [{ repositoryId: id, sourceMode: 'local' }], 'host'), { code: 'REMOTE_LINK_UNVERIFIED', details: { provider: 'producer', reason: 'a pasta do projeto não oferece nada que este app use.' } });
  await assert.rejects(resolveLinks(root, document, [{ repositoryId: id, sourceMode: 'ref', ref: 'nao-existe' }], 'host'), { code: 'LINKED_PROVIDER_FAILED', details: { provider: 'producer', reason: 'a versão nao-existe não existe mais.' } });
  runGit('checkout', '-qb', 'sem-config');
  runGit('rm', '-q', '.mobile-runner.json');
  runGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'sem contrato');
  runGit('checkout', '-q', 'main');
  await assert.rejects(resolveLinks(root, document, [{ repositoryId: id, sourceMode: 'ref', ref: 'sem-config' }], 'host'), { code: 'REMOTE_LINK_UNVERIFIED', details: { provider: 'producer', reason: 'a versão sem-config não tem a configuração do Runner.' } });
});

test('quem usa um provedor é derivado dos consumidores vivos e parar junto só vale para o que ele ligou e ninguém mais usa', async t => {
  const root = await fixture(t);
  const producer = await registerIn(root, 'producer', {});
  const provider = await announce(root, producer, 'RUNNING');
  const link = { repositoryId: producer.repository.id, sessionId: provider, startedHere: true };
  const first = await announce(root, producer, 'RUNNING', { repositoryId: 'a', links: [link] });
  const second = await announce(root, producer, 'RUNNING', { repositoryId: 'b', links: [link] });
  const shown = withLinkUsers(await listSessions(root));
  assert.deepEqual(shown.find(session => session.id === provider).usedBy.map(user => user.id).sort(), [first, second].sort());
  assert.equal(shown.find(session => session.id === first).links[0].state, 'RUNNING');
  await assert.rejects(checkedAlsoStop(root, first, [provider]), { code: 'LINKED_PROVIDER_IN_USE' });
  await assert.rejects(checkedAlsoStop(root, first, [second]), { code: 'ARGUMENT_INVALID' });
  assert.deepEqual(await checkedAlsoStop(root, first, []), []);
});
