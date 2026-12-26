import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture, root } from '../../../../support/core/helpers.mjs';
import { createCopilotoInstall } from '../../../../../electron/agents/copiloto/copiloto-install.mjs';

const source = path.join(root, 'copiloto');
const exists = file => access(file).then(() => true, () => false);
const claudeError = text => Object.assign(new Error('exit 1'), { stderr: `${text}\n` });

/** A claude CLI that keeps marketplaces and plugins in memory and records every call. */
function fakeClaude({ failOn, installedVersion, otherProfile } = {}) {
  const calls = [];
  const state = { marketplaces: new Set(), plugins: new Map(), disabled: new Set() };
  if (otherProfile) { state.plugins.set('runner-copiloto@mobile-runner', otherProfile); state.disabled.add('runner-copiloto@mobile-runner'); }
  if (installedVersion) { state.marketplaces.add('mobile-runner'); state.plugins.set('runner-copiloto@mobile-runner', installedVersion); }
  const run = async (_file, args) => {
    calls.push(args);
    const key = args.slice(0, 3).join(' ');
    if (failOn?.test(args.join(' '))) throw claudeError('Error: plugin directory is not valid');
    if (args[0] === 'plugin' && args[1] === 'list') return { stdout: JSON.stringify([...state.plugins].map(([id, version]) => ({ id, version, scope: 'user', enabled: !state.disabled.has(id) }))) };
    if (key === 'plugin marketplace add') { state.marketplaces.add('mobile-runner'); return { stdout: '' }; }
    if (key === 'plugin marketplace update' || key === 'plugin marketplace remove') {
      if (!state.marketplaces.has('mobile-runner')) throw claudeError('Marketplace not found');
      if (args[2] === 'remove') state.marketplaces.delete('mobile-runner');
      return { stdout: '' };
    }
    if (args[1] === 'install') { state.disabled.delete(args[2]); state.plugins.set(args[2], JSON.parse(await readFile(path.join(state.folder, '.claude-plugin/plugin.json'), 'utf8')).version); return { stdout: '' }; }
    if (args[1] === 'update') { state.plugins.set(args[2], JSON.parse(await readFile(path.join(state.folder, '.claude-plugin/plugin.json'), 'utf8')).version); return { stdout: '' }; }
    if (args[1] === 'uninstall') { if (!state.plugins.delete(args[2])) throw claudeError('Plugin not installed'); return { stdout: '' }; }
    throw new Error(`unexpected ${args.join(' ')}`);
  };
  return { run, calls, state };
}

async function setup(t, options = {}, version = '9.9.9') {
  const dataDir = await fixture(t);
  const claude = fakeClaude(options);
  claude.state.folder = path.join(dataDir, 'copiloto');
  const install = createCopilotoInstall({ source, dataDir, version, target: async () => ({ command: '/runner/node/bin/node' }),
    resolve: async () => '/bin/claude', run: claude.run });
  return { dataDir, claude, install, folder: claude.state.folder };
}

test('instalar: copia o plugin com a versão e o Node do Runner e só usa a CLI do Claude', async t => {
  const { claude, install, folder } = await setup(t);
  assert.equal((await install.install()).state, 'installed');
  assert.deepEqual(claude.calls.filter(args => args[1] !== 'list'), [
    ['plugin', 'marketplace', 'add', folder, '--scope', 'user'],
    ['plugin', 'install', 'runner-copiloto@mobile-runner', '--scope', 'user']]);
  const plugin = JSON.parse(await readFile(path.join(folder, '.claude-plugin/plugin.json'), 'utf8'));
  const marketplace = JSON.parse(await readFile(path.join(folder, '.claude-plugin/marketplace.json'), 'utf8'));
  assert.equal(plugin.version, '9.9.9');
  assert.equal(marketplace.plugins[0].version, '9.9.9');
  const hooks = JSON.parse(await readFile(path.join(folder, 'hooks/hooks.json'), 'utf8'));
  const commands = Object.values(hooks.hooks).flatMap(groups => groups.flatMap(group => group.hooks.map(hook => hook.command)));
  assert.equal(commands.length, 2);
  for (const command of commands) assert.ok(command.startsWith('"/runner/node/bin/node" "${CLAUDE_PLUGIN_ROOT}/scripts/hook.mjs"'), command);
  assert.deepEqual(JSON.parse(await readFile(path.join(folder, 'runner.json'), 'utf8')), { dataDir: path.dirname(folder), node: '/runner/node/bin/node', claude: '/bin/claude', version: '9.9.9' });
  assert.equal(await exists(path.join(folder, 'evals')), false);
});

test('atualizar: versão diferente da do Runner atualiza sozinha e preserva o plano', async t => {
  const { claude, install, folder } = await setup(t, { installedVersion: '1.0.0' }, '2.0.0');
  await mkdir(path.join(folder, 'work', 'abc'), { recursive: true });
  await writeFile(path.join(folder, 'work', 'abc', 'plano.json'), '{}');
  assert.equal((await install.status()).state, 'updating');
  await install.refresh();
  assert.deepEqual(claude.calls.filter(args => args[1] !== 'list'), [['plugin', 'marketplace', 'update', 'mobile-runner'], ['plugin', 'update', 'runner-copiloto@mobile-runner', '--scope', 'user']]);
  assert.deepEqual(await install.status(), { available: true, state: 'installed', version: '2.0.0' });
  assert.equal(await readFile(path.join(folder, 'work', 'abc', 'plano.json'), 'utf8'), '{}');
  claude.calls.length = 0;
  await install.refresh();
  assert.deepEqual(claude.calls.map(args => args[1]), ['list']);
});

test('abrir sem plugin instalado não instala nada', async t => {
  const { claude, install, folder } = await setup(t);
  await install.refresh();
  assert.deepEqual(claude.calls.map(args => args[1]), ['list']);
  assert.equal(await exists(folder), false);
});

test('remover: desinstala, tira o marketplace e apaga a pasta inteira, sem sobras', async t => {
  const { claude, install, folder, dataDir } = await setup(t);
  await install.install();
  await mkdir(path.join(folder, 'work', 'abc'), { recursive: true });
  await writeFile(path.join(folder, 'work', 'abc', 'plano.json'), '{}');
  assert.equal((await install.remove()).state, 'not-installed');
  assert.deepEqual(claude.calls.slice(-3).map(args => args.slice(0, 3).join(' ')), ['plugin uninstall runner-copiloto@mobile-runner', 'plugin marketplace remove', 'plugin list --json']);
  assert.equal(claude.state.marketplaces.size, 0);
  assert.equal(claude.state.plugins.size, 0);
  assert.equal(await exists(folder), false);
  assert.deepEqual(await readdir(dataDir), []);
});

test('remover o que já não existe não é erro', async t => {
  const { install, folder } = await setup(t);
  await mkdir(folder, { recursive: true });
  assert.equal((await install.remove()).state, 'not-installed');
  assert.equal(await exists(folder), false);
});

test('falha ao instalar mostra a causa da CLI, desfaz o que fez e não deixa pasta', async t => {
  const { claude, install, folder } = await setup(t, { failOn: /plugin install/ });
  await assert.rejects(install.install(), error => error.code === 'COPILOTO_INSTALL_FAILED' && error.details.reason === 'Error: plugin directory is not valid');
  assert.equal(claude.state.marketplaces.size, 0);
  assert.equal(await exists(folder), false);
});

test('falha ao remover mantém a pasta e diz a causa', async t => {
  const { install, folder } = await setup(t, { installedVersion: '9.9.9', failOn: /uninstall/ });
  await mkdir(folder, { recursive: true });
  await assert.rejects(install.remove(), error => error.code === 'COPILOTO_REMOVE_FAILED' && /not valid/.test(error.details.reason));
  assert.equal(await exists(folder), true);
});

test('sem o Claude instalado: instalar e remover dizem isso, e o cartão não aparece', async t => {
  const dataDir = await fixture(t);
  const install = createCopilotoInstall({ source, dataDir, version: '1.0.0', target: async () => ({ command: 'node' }), resolve: async () => { throw new Error('missing'); }, run: async () => { throw new Error('never'); } });
  assert.deepEqual(await install.status(), { available: false, state: 'not-installed' });
  await assert.rejects(install.install(), error => error.code === 'AGENT_NOT_INSTALLED');
  await assert.rejects(install.remove(), error => error.code === 'AGENT_NOT_INSTALLED');
});

test('sem Node para os hooks, a instalação para antes de tocar no Claude', async t => {
  const dataDir = await fixture(t);
  const claude = fakeClaude();
  const install = createCopilotoInstall({ source, dataDir, version: '1.0.0', target: async () => { throw Object.assign(new Error('AGENT_NODE_MISSING'), { code: 'AGENT_NODE_MISSING' }); }, resolve: async () => '/bin/claude', run: claude.run });
  await assert.rejects(install.install(), error => error.code === 'COPILOTO_INSTALL_FAILED');
  assert.equal(claude.state.marketplaces.size, 0);
});

test('perfil que divide a pasta de plugins com outro: instala e liga neste perfil', async t => {
  const { claude, install, folder } = await setup(t, { otherProfile: '9.9.9' });
  assert.equal((await install.status()).state, 'not-installed');
  assert.equal((await install.install()).state, 'installed');
  assert.deepEqual(claude.calls.filter(args => args[1] !== 'list'), [
    ['plugin', 'marketplace', 'add', folder, '--scope', 'user'],
    ['plugin', 'install', 'runner-copiloto@mobile-runner', '--scope', 'user']]);
});

test('atualização que falha diz que a atualização falhou e mantém o Copiloto que já estava instalado', async t => {
  const { claude, install } = await setup(t, { installedVersion: '0.0.1', failOn: /^plugin update/ });
  await assert.rejects(install.install(), { code: 'COPILOTO_UPDATE_FAILED' });
  assert.equal(claude.state.plugins.get('runner-copiloto@mobile-runner'), '0.0.1');
  assert.ok(!claude.calls.some(args => args[1] === 'uninstall'));
});
