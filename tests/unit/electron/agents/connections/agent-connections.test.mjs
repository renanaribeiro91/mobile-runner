import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture } from '../../../../support/core/helpers.mjs';
import { agentArguments, agentDirs, createAgentConnections } from '../../../../../electron/agents/connections/agent-connections.mjs';
import { connectionState } from '../../../../../electron/agents/connections/agent-state.mjs';

const target = { command: '/Apps/Mobile Runner; rm -rf /', args: ['/Apps/src/cli.mjs', 'mcp'], env: { ELECTRON_RUN_AS_NODE: '1', MR_DATA_DIR: '/data dir/$HOME' } };

test('argumentos de conectar e remover: fixos, sem shell e sem interpolar nada', () => {
  const claude = agentArguments('claude', target);
  assert.deepEqual(claude.add, ['mcp', 'add', '--scope', 'user', 'mobile-runner', '-e', 'ELECTRON_RUN_AS_NODE=1', '-e', 'MR_DATA_DIR=/data dir/$HOME', '--', target.command, ...target.args]);
  assert.deepEqual(claude.remove, ['mcp', 'remove', '--scope', 'user', 'mobile-runner']);
  assert.deepEqual(claude.get, ['mcp', 'get', 'mobile-runner']);
});

const claudeText = (command, args, dir) => `mobile-runner:\n  Scope: User config\n  Status: ✘ Failed to connect\n  Type: stdio\n  Command: ${command}\n  Args: ${args}\n  Environment:\n    ELECTRON_RUN_AS_NODE=1\n    MR_DATA_DIR=${dir}\n`;
const here = { command: '/Apps/MR', args: ['/Apps/src/cli.mjs', 'mcp'], env: { ELECTRON_RUN_AS_NODE: '1', MR_DATA_DIR: '/data' } };

test('estado lido da saída do Claude: conectado ou desatualizado', () => {
  assert.equal(connectionState('claude', claudeText('/Apps/MR', '/Apps/src/cli.mjs mcp', '/data'), here), 'connected');
  assert.equal(connectionState('claude', claudeText('/Old/MR', '/Apps/src/cli.mjs mcp', '/data'), here), 'outdated');
  assert.equal(connectionState('claude', claudeText('/Apps/MR', '/Apps/src/cli.mjs mcp', '/other'), here), 'outdated');
});

function fake({ installed = ['claude'], configuredFor = {} } = {}) {
  const calls = [];
  const connections = createAgentConnections({ target: here,
    resolve: async name => { if (!installed.includes(name)) throw new Error('missing'); return `/bin/${name}`; },
    run: async (file, args) => {
      calls.push([file, args]);
      const agent = 'claude';
      if (args[1] === 'get') { if (!(agent in configuredFor)) throw new Error('exit 1'); return { stdout: configuredFor[agent] }; }
      if (args[1] === 'add') configuredFor[agent] = claudeText('/Apps/MR', '/Apps/src/cli.mjs mcp', '/data');
      if (args[1] === 'remove') delete configuredFor[agent];
      return { stdout: '' };
    } });
  return { connections, calls, configuredFor };
}

test('status: não instalado, não conectado, conectado e desatualizado', async () => {
  const { connections } = fake({ configuredFor: { claude: claudeText('/Old/MR', '/Apps/src/cli.mjs mcp', '/data') } });
  assert.deepEqual((await connections.status()).agents.map(item => [item.agent, item.state]), [['claude', 'outdated']]);
  const [missing] = (await fake({ installed: [] }).connections.status()).agents;
  assert.equal(missing.state, 'not-installed');
  assert.match(missing.installUrl, /^https:\/\//);
  assert.equal((await fake().connections.status()).agents[0].state, 'not-connected');
});

test('conectar adiciona; atualizar remove antes; remover desfaz; erros têm código do catálogo', async () => {
  const { connections, calls, configuredFor } = fake();
  assert.equal((await connections.connect('claude')).state, 'connected');
  assert.deepEqual(calls.filter(([, args]) => args[1] !== 'get').map(([, args]) => args[1]), ['add']);
  configuredFor.claude = claudeText('/Old/MR', '/x mcp', '/data');
  await connections.connect('claude');
  assert.deepEqual(calls.filter(([, args]) => args[1] !== 'get').map(([, args]) => args[1]), ['add', 'remove', 'add']);
  assert.equal((await connections.disconnect('claude')).state, 'not-connected');
  await assert.rejects(fake({ installed: [] }).connections.connect('claude'), { code: 'AGENT_NOT_INSTALLED' });
  const broken = createAgentConnections({ target: here, resolve: async () => '/bin/claude', run: async () => { throw new Error('boom'); } });
  await assert.rejects(broken.connect('claude'), { code: 'AGENT_CONNECT_FAILED' });
  await assert.rejects(broken.disconnect('claude'), { code: 'AGENT_DISCONNECT_FAILED' });
  const absent = createAgentConnections({ target: here, resolve: async () => '/bin/claude', run: async (_file, args) => {
    if (args[1] === 'remove') throw Object.assign(new Error('exit 1'), { stderr: 'No MCP server named "mobile-runner" in user scope' });
    throw new Error('exit 1');
  } });
  assert.equal((await absent.disconnect('claude')).state, 'not-connected');
});

const entryIn = (root, folder) => `${root}/runtime/${folder}/src/cli.mjs`;
const targetFor = (root, folder) => import('../../../../../electron/agents/target/agent-target.mjs').then(({ resolveAgentTarget }) => resolveAgentTarget({ dataDir: root,
  resolveNode: async name => `/opt/example/bin/${name}`, resolveEntry: async () => entryIn(root, folder) }));

test('o comando do agente é um Node real e um iniciador de caminho fixo que aponta para a entrada atual', async t => {
  const root = await fixture(t);
  for (const folder of ['abc', 'def']) { await mkdir(path.dirname(entryIn(root, folder)), { recursive: true }); await writeFile(entryIn(root, folder), ''); }
  const first = await targetFor(root, 'abc');
  assert.deepEqual(first, { command: '/opt/example/bin/node', args: [`${root}/bin/mcp.mjs`, 'mcp'], env: { MR_DATA_DIR: root } });
  assert.notEqual(first.command, process.execPath);
  const launcher = await readFile(first.args[0], 'utf8');
  assert.equal(launcher, `const { main } = await import(${JSON.stringify(pathToFileURL(entryIn(root, 'abc')).href)});\nawait main(process.argv.slice(2));\n`);
  assert.equal((await stat(first.args[0])).mode & 0o777, 0o600);
  const before = (await stat(first.args[0])).mtimeMs;
  await targetFor(root, 'abc');
  assert.equal((await stat(first.args[0])).mtimeMs, before);
  assert.deepEqual(await targetFor(root, 'def'), { ...first });
  assert.match(await readFile(first.args[0], 'utf8'), /runtime\/def\/src\/cli\.mjs/);
  assert.deepEqual((await readdir(`${root}/bin`)).sort(), ['mcp-runtime', 'mcp.mjs']);
});

test('atualizar mantém só a versão atual e a anterior e apaga temporários velhos', async t => {
  const root = await fixture(t);
  for (const folder of ['v1', 'v2', 'v3', '.stage-old', '.stage-new']) { await mkdir(path.dirname(entryIn(root, folder)), { recursive: true }); await writeFile(entryIn(root, folder), ''); }
  const old = new Date(Date.now() - 2 * 3600 * 1000);
  await utimes(`${root}/runtime/.stage-old`, old, old);
  await targetFor(root, 'v1');
  assert.deepEqual((await readdir(`${root}/runtime`)).sort(), ['.stage-new', 'v1']);
  for (const folder of ['v2', 'v3']) { await mkdir(path.dirname(entryIn(root, folder)), { recursive: true }); await writeFile(entryIn(root, folder), ''); }
  await targetFor(root, 'v2');
  assert.deepEqual((await readdir(`${root}/runtime`)).sort(), ['.stage-new', 'v1', 'v2']);
  await mkdir(path.dirname(entryIn(root, 'v3')), { recursive: true }); await writeFile(entryIn(root, 'v3'), '');
  await targetFor(root, 'v3');
  assert.deepEqual((await readdir(`${root}/runtime`)).sort(), ['.stage-new', 'v2', 'v3']);
});

test('refresh reconecta só o que está desatualizado', async () => {
  const stale = fake({ configuredFor: { claude: claudeText('/Old/MR', '/old/runtime/abc/src/cli.mjs mcp', '/data') } });
  await stale.connections.refresh();
  assert.deepEqual(stale.calls.filter(([, args]) => args[1] !== 'get').map(([, args]) => args[1]), ['remove', 'add']);
  assert.equal((await stale.connections.status()).agents[0].state, 'connected');
  const current = fake({ configuredFor: { claude: claudeText('/Apps/MR', '/Apps/src/cli.mjs mcp', '/data') } });
  await current.connections.refresh();
  const absent = fake();
  await absent.connections.refresh();
  const missing = fake({ installed: [] });
  await missing.connections.refresh();
  for (const { calls } of [current, absent, missing]) assert.deepEqual(calls.filter(([, args]) => args[1] !== 'get'), []);
});

test('o destino pode ser carregado sob demanda', async () => {
  const calls = [];
  const connections = createAgentConnections({ target: async () => here, resolve: async () => '/bin/claude',
    run: async (_file, args) => { calls.push(args); return { stdout: claudeText(here.command, here.args.join(' '), '/data') }; } });
  assert.equal((await connections.status()).agents[0].state, 'connected');
  assert.equal(calls.length, 1);
});

test('a conferência que estourou o tempo vira estado desconhecido, não "não conectado"', async () => {
  const timedOut = createAgentConnections({ target: here, resolve: async () => '/bin/claude', run: async () => { throw Object.assign(new Error('timeout'), { killed: true, signal: 'SIGTERM' }); } });
  assert.deepEqual((await timedOut.status()).agents, [{ agent: 'claude', state: 'unknown' }]);
  const absent = createAgentConnections({ target: here, resolve: async () => '/bin/claude', run: async () => { throw new Error('exit 1'); } });
  assert.deepEqual((await absent.status()).agents, [{ agent: 'claude', state: 'not-connected' }]);
});

test('Windows: o Claude instalado pelo npm (%APPDATA%\\npm) entra na busca', () => {
  assert.ok(agentDirs({ APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }).includes(path.join('C:\\Users\\a\\AppData\\Roaming', 'npm')));
  assert.equal(agentDirs({}).some(dir => dir.endsWith('npm')), false);
});

test('sem Node no computador, o agente usa o Node que o Runner baixou; sem nenhum, a mensagem nomeia o Node', async t => {
  const root = await fixture(t);
  const entry = entryIn(root, 'abc');
  await mkdir(path.dirname(entry), { recursive: true }); await writeFile(entry, '');
  const { resolveAgentTarget } = await import('../../../../../electron/agents/target/agent-target.mjs');
  const options = { dataDir: root, resolveNode: async () => { throw new Error('BINARY_NOT_FOUND'); }, resolveEntry: async () => entry };
  await assert.rejects(resolveAgentTarget(options), { code: 'AGENT_NODE_MISSING' });
  for (const version of ['v20.9.0', 'v22.4.1', 'v22.10.0']) {
    const file = path.join(root, 'runtimes', version, process.platform === 'win32' ? 'node.exe' : 'bin/node');
    await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, '', { mode: 0o755 });
  }
  assert.equal((await resolveAgentTarget(options)).command, path.join(root, 'runtimes', 'v22.10.0', process.platform === 'win32' ? 'node.exe' : 'bin/node'));
});
