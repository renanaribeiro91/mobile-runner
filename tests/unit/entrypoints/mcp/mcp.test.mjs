import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { callTimeout, connectOnce, handleMessage, serveMcp, callRunner, createRunnerCaller, openApp, openArguments, waitForRunner, tools } from '../../../../src/mcp.mjs';
import { runnerEstado } from '../../../../copiloto/scripts/shared/runner-socket.mjs';
import { agentChannels, startAgentSocket } from '../../../../src/contexts/agents/infrastructure/agent-socket.mjs';
import { controlValidators } from '../../../../electron/ipc/validation/ipc-schemas.mjs';
import { errorMessages } from '../../../../src/shared/domain/errors/error-messages.mjs';

const SID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const sessions = [{ id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', repositoryId: 'fed', stage: 'dev', platform: 'web', state: 'RUNNING', port: 4200, remoteUrl: 'http://localhost:4200/remoteEntry.js' }];

test('initialize, tools/list e ping seguem o MCP', async () => {
  const init = await handleMessage(rpc('initialize', {}), async () => null, '9.9.9');
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: true } });
  assert.deepEqual(init.result.serverInfo, { name: 'mobile-runner', version: '9.9.9' });
  assert.match(init.result.instructions, /session_run[\s\S]*device_observe[\s\S]*session_logs/);
  assert.ok(init.result.instructions.length <= 900);
  const list = await handleMessage(rpc('tools/list'), async () => null, '9.9.9');
  assert.deepEqual(list.result.tools.map(tool => tool.name), tools.map(tool => tool.name));
  assert.equal(list.result.tools.length, 60);
  assert.equal(list.result.tools[0].name, 'runner_ask');
  assert.deepEqual((await handleMessage(rpc('ping'), async () => null, '')).result, {});
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, async () => null, ''), null);
  assert.equal((await handleMessage(rpc('nada'), async () => null, '')).error.code, -32601);
});

test('session_plan leva linkTo como links de projeto e devolve só as pendências', async () => {
  const calls = [];
  const call = async (channel, payload) => {
    if (channel === 'catalog.list') return REGISTRY;
    calls.push([channel, payload]);
    return { status: 'BLOCKED', planDigest: null, items: [{ id: 'git', status: 'ok', message: 'ok' }, { id: 'node', status: 'blocked', message: 'Node ausente' }] };
  };
  const response = await handleMessage(rpc('tools/call', { name: 'session_plan', arguments: { project: 'mob', environment: 'dev', platform: 'android', linkTo: [{ project: 'carrinho', ref: 'develop' }, { project: 'pagamentos' }] } }), call, '');
  assert.equal(calls[0][0], 'session.plan');
  assert.deepEqual(calls[0][1].links, [{ repositoryId: 'carrinho', sourceMode: 'ref', ref: 'develop' }, { repositoryId: 'pagamentos', sourceMode: 'local' }]);
  assert.equal('remoteUrls' in calls[0][1], false);
  assert.equal(calls[0][1].sourceMode, 'local');
  assert.deepEqual(JSON.parse(response.result.content[0].text), { status: 'BLOCKED', pending: [{ id: 'node', status: 'blocked', message: 'Node ausente' }] });
});

test('session_start envia só intenção e digest e erro do núcleo vira isError', async () => {
  const calls = [];
  const call = async (channel, payload) => { if (channel === 'catalog.list') return REGISTRY; calls.push([channel, payload]); throw Object.assign(new Error(), { code: 'PREFLIGHT_STALE' }); };
  const response = await handleMessage(rpc('tools/call', { name: 'session_start', arguments: { project: 'fed', environment: 'prod', platform: 'web', planDigest: 'a'.repeat(64), ref: 'main' } }), call, '');
  assert.equal('prodConfirmed' in calls[0][1], false);
  assert.deepEqual(calls[0][1].intent, { repositoryId: 'fed', stage: 'prod', platform: 'web', variant: '', sourceMode: 'ref', ref: 'main' });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /^PREFLIGHT_STALE: /);
});

test('agente sem permissão na sessão: recebe uma linha, sem erro, com o que ainda pode fazer e o que pedir', async () => {
  const SESSION_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  for (const [name, args] of [['device_observe', {}], ['device_act', { action: 'tap', target: 'Entrar' }], ['device_wait', { for: { idle: true } }]]) {
    const response = await handleMessage(rpc('tools/call', { name, arguments: { session: SESSION_ID, ...args } }), async channel => { if (channel === 'catalog.list') return REGISTRY; throw Object.assign(new Error(), { code: 'AGENT_CONTROL_OFF' }); }, '');
    assert.notEqual(response.result.isError, true, name);
    assert.match(response.result.content[0].text, /^A pessoa não deu permissão .*session_capture.*"Agente pode tocar e digitar"/, name);
    assert.equal(response.result.content[0].text.includes('\n'), false, name);
  }
});

test('ferramenta desconhecida e sessions_list', async () => {
  const call = async () => sessions;
  assert.equal((await handleMessage(rpc('tools/call', { name: 'x', arguments: {} }), call, '')).error.code, -32602);
  const listed = await handleMessage(rpc('tools/call', { name: 'sessions_list', arguments: {} }), call, '');
  assert.deepEqual(JSON.parse(listed.result.content[0].text), [{ id: sessions[0].id, project: 'fed', environment: 'dev', platform: 'web', state: 'RUNNING', kind: 'Desenvolver', url: 'http://localhost:4200', port: 4200, remoteUrl: sessions[0].remoteUrl }]);
  const rich = await handleMessage(rpc('tools/call', { name: 'sessions_list', arguments: {} }), async () => [{ ...sessions[0], variant: 'a', commit: { branch: 'develop' }, commitSha: 'abc', artifact: { name: 'app.apk', appId: 'br.app' }, links: [{ repositoryId: 'x', sessionId: 'y' }], createdAt: '2026-12-03T10:00:00Z' }], '');
  assert.deepEqual(JSON.parse(rich.result.content[0].text)[0], { id: sessions[0].id, project: 'fed', environment: 'dev', platform: 'web', variant: 'a', state: 'RUNNING', kind: 'Desenvolver', branch: 'develop', code: 'develop · local · abc', commit: 'abc', url: 'http://localhost:4200', port: 4200,
    remoteUrl: sessions[0].remoteUrl, artifact: { name: 'app.apk', appId: 'br.app' }, links: [{ project: 'x', source: 'código local', session: 'y' }], startedAt: '2026-12-03T10:00:00Z' });
  const views = async extra => JSON.parse((await handleMessage(rpc('tools/call', { name: 'sessions_list', arguments: { all: true } }), async () => [{ ...sessions[0], ...extra }], '')).result.content[0].text)[0];
  const branch = await views({ sourceMode: 'ref', ref: 'develop', commit: { branch: 'develop' }, appVersion: '1.4.2' });
  assert.deepEqual([branch.code, branch.version], ['develop · v1.4.2', 'v1.4.2']);
  const local = await views({ sourceMode: 'local', commit: { branch: 'develop' }, appVersion: '1.4.2' });
  assert.equal(local.code, 'develop · local · v1.4.2');
  // O tipo vem do modo gravado, pela mesma função da lista e do detalhe.
  assert.equal(branch.kind, 'Testar uma branch');
  assert.equal(local.kind, 'Desenvolver');
  assert.equal((await views({ sourceMode: 'local', platform: 'ios', liveReload: { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' } })).kind, 'Desenvolver', 'local sem Live Reload ainda é o código local');
  assert.equal((await views({ sourceMode: undefined, state: 'CREATED' })).kind, 'Desenvolver', 'sem modo gravado ainda: lido como local, como o motor lê');
  assert.equal((await views({ sourceMode: 'ref', ref: 'v1.0', links: [{ repositoryId: 'x', sessionId: 'y' }] })).kind, 'Testar uma branch', 'tag, com projeto ligado');
});

test('session_screenshot devolve imagem MCP e device_input não existe mais', async () => {
  const calls = [];
  const call = async (channel, payload) => { calls.push([channel, payload]); return channel === 'artifact.screenshot' ? { dataUrl: 'data:image/png;base64,QUJD' } : { sent: true }; };
  const shot = await handleMessage(rpc('tools/call', { name: 'session_screenshot', arguments: { session: SID } }), call, '');
  assert.deepEqual(shot.result.content, [{ type: 'image', data: 'QUJD', mimeType: 'image/png' }]);
  assert.equal(tools.some(tool => tool.name === 'device_input'), false);
  assert.equal(agentChannels.has('device.input'), false);
  const gone = await handleMessage(rpc('tools/call', { name: 'device_input', arguments: { session: SID, action: 'tap', x: 1, y: 2 } }), call, '');
  assert.ok(gone.error || gone.result?.isError);
  assert.equal(calls.length, 1);
});

const unreachable = () => Object.assign(new Error('RUNNER_NOT_OPEN'), { code: 'RUNNER_NOT_OPEN', unreachable: true });

test('Runner fechado: abre o app, espera o socket e repete a mesma chamada', async () => {
  const events = [];
  let open = false;
  const connect = async (channel, payload, root) => { events.push(['connect', channel, payload, root]); if (!open) throw unreachable(); return [{ id: 'p' }]; };
  const call = createRunnerCaller({ connect, launch: async () => { events.push(['launch']); }, waitReady: async () => { events.push(['wait']); open = true; } });
  assert.deepEqual(await call('catalog.list', { a: 1 }, '/dados'), [{ id: 'p' }]);
  assert.deepEqual(events.map(event => event[0]), ['connect', 'launch', 'wait', 'connect']);
  assert.deepEqual(events[3], ['connect', 'catalog.list', { a: 1 }, '/dados']);
});

test('chamadas paralelas com o Runner fechado abrem o app uma vez só', async () => {
  let launches = 0;
  let open = false;
  const connect = async () => { if (!open) throw unreachable(); return 'ok'; };
  const call = createRunnerCaller({ connect, launch: async () => { launches++; }, waitReady: async () => { await new Promise(resolve => setTimeout(resolve, 20)); open = true; } });
  assert.deepEqual(await Promise.all([call('a', {}), call('b', {}), call('c', {})]), ['ok', 'ok', 'ok']);
  assert.equal(launches, 1);
});

test('Runner aberto não abre nada; erro do núcleo e falha no meio da chamada não reabrem o app', async () => {
  let launches = 0;
  const launch = async () => { launches++; };
  assert.equal(await createRunnerCaller({ connect: async () => 'ok', launch })('a', {}), 'ok');
  await assert.rejects(createRunnerCaller({ connect: async () => { throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' }); }, launch })('a', {}), { code: 'SESSION_NOT_LIVE' });
  await assert.rejects(createRunnerCaller({ connect: async () => { throw Object.assign(new Error(), { code: 'RUNNER_NOT_OPEN' }); }, launch })('a', {}), { code: 'RUNNER_NOT_OPEN' });
  assert.equal(launches, 0);
});

test('app não instalado e app que não abre a tempo respondem erros próprios, com causa e ação', async () => {
  const connect = async () => { throw unreachable(); };
  const missing = createRunnerCaller({ connect, launch: async () => { throw Object.assign(new Error(), { code: 'RUNNER_NOT_INSTALLED' }); }, waitReady: async () => {} });
  const slow = createRunnerCaller({ connect, launch: async () => {}, waitReady: async () => { throw Object.assign(new Error(), { code: 'RUNNER_DID_NOT_START' }); } });
  const reply = await handleMessage(rpc('tools/call', { name: 'runner_status', arguments: {} }), missing, '1');
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0].text, /^RUNNER_NOT_INSTALLED: O Mobile Runner não está instalado.*scripts\/install\.sh/);
  const late = await handleMessage(rpc('tools/call', { name: 'runner_status', arguments: {} }), slow, '1');
  assert.match(late.result.content[0].text, /^RUNNER_DID_NOT_START: O Mobile Runner não abriu a tempo/);
});

test('openApp leva o MR_DATA_DIR ao app que abre e não inventa a variável quando ela não existe', () => {
  assert.deepEqual(openArguments('/Apps/Mobile Runner.app', { MR_DATA_DIR: '/tmp/dados' }), ['-g', '--env', 'MR_DATA_DIR=/tmp/dados', '/Apps/Mobile Runner.app']);
  assert.deepEqual(openArguments('/Apps/Mobile Runner.app', {}), ['-g', '/Apps/Mobile Runner.app']);
});

test('openApp no Windows e no Linux abre o programa que o app deixou anotado; sem anotação, ou se ele saiu do lugar, pede para a pessoa abrir', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-mcp-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'bin'));
  const program = path.join(root, 'Mobile Runner'), opened = path.join(root, 'abriu');
  for (const platform of ['win32', 'linux']) {
    await rm(path.join(root, 'bin/app-path'), { force: true });
    await assert.rejects(openApp(undefined, platform, root), { code: 'RUNNER_NOT_OPEN' });
    await writeFile(path.join(root, 'bin/app-path'), path.join(root, 'saiu-do-lugar'));
    await assert.rejects(openApp(undefined, platform, root), { code: 'RUNNER_NOT_OPEN' });
    await writeFile(program, `#!/bin/sh\n: > '${opened}'\n`, { mode: 0o755 });
    await writeFile(path.join(root, 'bin/app-path'), program);
    if (process.platform === 'win32') continue;
    await openApp(undefined, platform, root);
    for (let tries = 0; tries < 100 && !await access(opened).then(() => true, () => false); tries++) await new Promise(resolve => setTimeout(resolve, 20));
    await rm(opened);
  }
});

test('Runner aberto que demora diz que está demorando, não que está fechado', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-mcp-')));
  const socket = await startAgentSocket({ dataDir: root, handle: () => new Promise(() => {}) });
  try { await assert.rejects(connectOnce('catalog.list', {}, root, 150), { code: 'CORE_TIMEOUT' }); }
  finally { await socket.close(); await rm(root, { recursive: true, force: true }); }
});

test('openApp sem o app na pasta de instalação diz que não está instalado; waitForRunner sem socket estoura o prazo', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-mcp-')));
  try {
    await assert.rejects(openApp(root, 'darwin'), { code: 'RUNNER_NOT_INSTALLED' });
    let launched = 0;
    await assert.rejects(createRunnerCaller({ launch: async () => { launched++; }, waitReady: async () => {} })('catalog.list', {}, root), { code: 'RUNNER_NOT_OPEN' });
    assert.equal(launched, 1);
    await assert.rejects(waitForRunner(root, { deadlineMs: 60, pollMs: 10 }), { code: 'RUNNER_DID_NOT_START' });
    const socket = await startAgentSocket({ dataDir: root, handle: async () => null });
    try { await waitForRunner(root, { deadlineMs: 500, pollMs: 10 }); } finally { await socket.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('através de um socket falso: sucesso, erro do núcleo e canal fora da allowlist', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-mcp-')));
  const handle = async channel => {
    if (channel === 'session.list') throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
    if (channel === 'device.act') throw Object.assign(new Error(), { code: 'OPERATION_UNSUPPORTED', reason: 'Sem gestos.' });
    return [{ id: 'p', manifest: {} }];
  };
  const socket = await startAgentSocket({ dataDir: root, handle, failure: error => ({ code: error.code, ...(error.reason ? { reason: error.reason } : {}) }) });
  try {
    assert.deepEqual(await callRunner('catalog.list', {}, root), [{ id: 'p', manifest: {} }]);
    await assert.rejects(callRunner('session.list', {}, root), { code: 'SESSION_NOT_LIVE' });
    await assert.rejects(callRunner('core.shutdown', {}, root), { code: 'COMMAND_INVALID' });
    await assert.rejects(callRunner('device.act', {}, root), { code: 'OPERATION_UNSUPPORTED', reason: 'Sem gestos.' });
    const status = await handleMessage(rpc('tools/call', { name: 'runner_status', arguments: {} }), (channel, payload) => callRunner(channel, payload, root), '1');
    assert.match(status.result.content[0].text, /^SESSION_NOT_LIVE/);
  } finally { await socket.close(); await rm(root, { recursive: true, force: true }); }
});

test('o initialize do MCP e a conferência do Copiloto não contam como o agente em uso; a chamada de ferramenta conta', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-mcp-')));
  const events = [];
  const socket = await startAgentSocket({ dataDir: root, handle: async () => [], onActivity: activity => events.push(activity) });
  try {
    await callRunner('agents.profile', {}, root);
    await runnerEstado(root);
    assert.deepEqual(events, []);
    await callRunner('catalog.list', {}, root);
    assert.deepEqual(events, [{ active: true, sessions: [] }]);
  } finally { await socket.close(); await rm(root, { recursive: true, force: true }); }
});

test('ferramentas de evidência mapeiam para os canais do núcleo', async () => {
  const calls = [];
  const call = async (channel, payload) => { calls.push([channel, payload]); return channel === 'session.capture' ? { file: '/d/c.png', dataUrl: 'data:image/png;base64,QUJD' } : { ok: true }; };
  const run = (name, args) => handleMessage(rpc('tools/call', { name, arguments: args }), call, '');
  const shot = await run('session_capture', { session: SID });
  assert.deepEqual(shot.result.content, [{ type: 'image', data: 'QUJD', mimeType: 'image/png' }, { type: 'text', text: '/d/c.png' }]);
  await run('session_record_start', { session: SID });
  await run('session_record_stop', { session: SID });
  await run('session_record_start', { session: SID, steps: false });
  await run('session_evidence', { session: SID, title: 'T', notes: 'N' });
  assert.deepEqual(calls.slice(1), [['session.record', { sessionId: SID, action: 'start', steps: true }], ['session.record', { sessionId: SID, action: 'stop' }], ['session.record', { sessionId: SID, action: 'start', steps: false }], ['session.evidence', { sessionId: SID, title: 'T', notes: 'N' }]]);
  const failing = await handleMessage(rpc('tools/call', { name: 'session_capture', arguments: { session: SID } }), async () => { throw Object.assign(new Error(), { code: 'CAPTURE_UNSUPPORTED' }); }, '');
  assert.match(failing.result.content[0].text, /^CAPTURE_UNSUPPORTED: O Runner não grava vídeo deste aparelho por aqui\./);
});

test('variante do projeto chega à intenção e aparece em projects_list', async () => {
  const calls = [];
  const call = async (channel, payload) => { calls.push([channel, payload]); return channel === 'catalog.list' ? [{ id: 'p', manifest: { variants: ['a', 'b'], stages: {}, platforms: {} } }] : { status: 'READY', planDigest: 'x', items: [] }; };
  await handleMessage(rpc('tools/call', { name: 'session_plan', arguments: { project: 'p', environment: 'dev', platform: 'ios', variant: 'b' } }), call, '');
  assert.equal(calls.find(([channel]) => channel === 'session.plan')[1].variant, 'b');
  const offered = async (channel, payload) => channel === 'catalog.list' ? [{ id: 'p', manifest: { stages: {}, platforms: {} } }] : channel === 'session.options' ? { stages: {}, platforms: {}, variants: ['a', 'b'] } : call(channel, payload);
  const listed = await handleMessage(rpc('tools/call', { name: 'projects_list', arguments: {} }), offered, '');
  assert.deepEqual(JSON.parse(listed.result.content[0].text)[0].variants, ['a', 'b']);
});

test('projects_list mostra o que o .mobile-runner.json da pasta oferece, não o cadastro antigo', async () => {
  const catalog = [{ id: 'sem', manifest: { displayName: 'sem', stages: { dev: {} }, platforms: { web: {} } } }, { id: 'com', manifest: { displayName: 'com', stages: { velho: {} }, platforms: { web: {} } } }];
  const options = { sem: { stages: {}, platforms: {}, variants: [], noConfiguration: true },
    com: { stages: { hml: { description: 'Homologação' } }, platforms: { web: {}, android: {}, ios: null }, variants: [], contract: { names: { environments: { hml: 'Homologação' }, variants: {} } } } };
  const reply = await handleMessage(rpc('tools/call', { name: 'projects_list', arguments: {} }), async (channel, payload) => channel === 'catalog.list' ? catalog : options[payload.repositoryId], '');
  assert.deepEqual(JSON.parse(reply.result.content[0].text), [
    { id: 'sem', name: 'sem', environments: [], platforms: [], noConfiguration: true },
    { id: 'com', name: 'com', environments: [{ id: 'hml', name: 'Homologação', description: 'Homologação' }], platforms: ['web', 'android'] }]);
});

const REGISTRY = ['p', 'app', 'x', 'fed', 'mob', 'carrinho', 'pagamentos'].map(id => ({ id, manifest: { displayName: id } }));
const call = async (tool, args, answers) => {
  const seen = [];
  const reply = await handleMessage(rpc('tools/call', { name: tool, arguments: args }), async (channel, payload) => { if (channel === 'catalog.list' && !(channel in answers)) return REGISTRY; seen.push({ channel, payload }); return answers[channel]; }, '');
  return { seen, text: reply.result.content[0].text, error: reply.result.isError };
};
const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const events = [
  { id: '0a1b2c3d4-0', ts: '2026-11-28T10:00:01.000Z', channel: 'runner', severity: 'info', message: 'Instalando o Node 18.20.2', code: 'PHASE_NODE_INSTALL' },
  { id: '0a1b2c3d5-0', ts: '2026-11-28T10:00:05.000Z', channel: 'console', severity: 'error', message: 'TypeError: x is undefined' },
  { id: '0a1b2c3d6-0', ts: '2026-11-28T10:00:06.000Z', channel: 'http', severity: 'info', message: 'GET 200 /api/itens · 120 ms' },
  { id: '0a1b2c3d7-0', ts: '2026-11-28T10:00:07.000Z', channel: 'http', severity: 'warn', message: 'POST 404 /api/login · 30 ms' },
];

test('session_logs entrega "id hora origem nível mensagem" e repassa os filtros ao núcleo', async () => {
  const { seen, text } = await call('session_logs', { session: SESSION, channel: ['http', 'console'], severity: 'warn', since: '0a1b2c3d4-0', limit: 20 }, { 'logs.query': events.slice(2) });
  assert.deepEqual(seen[0].payload, { sessionId: SESSION, channels: ['http', 'console'], minSeverity: 'warn', since: '0a1b2c3d4-0', limit: 20 });
  assert.equal(text.split('\n')[0], '0a1b2c3d6-0 10:00:06 http info GET 200 /api/itens · 120 ms');
  assert.match(text, /Último id: 0a1b2c3d7-0$/);
  assert.equal((await call('session_logs', { session: SESSION }, { 'logs.query': [] })).text, 'Sem eventos.');
});

test('session_request devolve a requisição completa e o binário só por tipo, tamanho e caminho', async () => {
  const detail = { method: 'POST', url: 'https://api.exemplo.com/login?x=1', status: 200, durationMs: 33.2, requestHeaders: { Authorization: 'Bearer ABC' }, responseHeaders: { 'content-type': 'image/png' },
    request: { kind: 'json', size: 12, text: '{\n  "a": 1\n}' }, response: { kind: 'binary', size: 2048, contentType: 'image/png', path: '/dados/x.response.body' } };
  const { seen, text } = await call('session_request', { session: SESSION, id: '0a1b2c3d6-0' }, { 'session.request': detail });
  assert.deepEqual(seen[0], { channel: 'session.request', payload: { sessionId: SESSION, id: '0a1b2c3d6-0' } });
  assert.match(text, /^POST https:\/\/api\.exemplo\.com\/login\?x=1\nStatus: 200\nDuração: 33 ms/);
  assert.match(text, /Authorization: Bearer ABC/);
  assert.match(text, /image\/png · 2 KB · arquivo: \/dados\/x\.response\.body/);
  const missing = await call('session_request', { session: SESSION, id: '0a1b2c3d9-0' }, { 'session.request': null });
  assert.equal(missing.error, true); assert.match(missing.text, /^REQUEST_NOT_FOUND/);
});

test('session_request mostra quem chamou e session_logs aponta o código do app quando há source map', async () => {
  const frame = { function: 'load', url: 'http://app/main.js', line: 5, column: 3, source: { file: 'src/app/api.ts', line: 12, column: 9 } };
  const detail = { method: 'GET', url: 'https://api.exemplo.com/a', status: 500, requestHeaders: {}, responseHeaders: {}, initiator: [frame], request: { kind: 'empty', size: 0 }, response: { kind: 'empty', size: 0 } };
  assert.match((await call('session_request', { session: SESSION, id: '0a1b2c3d6-0' }, { 'session.request': detail })).text, /Chamada por:\n  load \(src\/app\/api\.ts:12:9\)/);
  const error = { id: '0a1b2c3d1-0', ts: '2026-01-01T10:00:00.000Z', channel: 'console', severity: 'error', message: 'falhou', detail: { stack: [frame] } };
  const mappedLogs = (await call('session_logs', { session: SESSION }, { 'logs.query': [error] })).text;
  assert.match(mappedLogs, /em load \(src\/app\/api\.ts:12:9\)/);
  assert.doesNotMatch(mappedLogs, /Sem source map/);
  const raw = { ...error, detail: { stack: [{ ...frame, source: undefined }] } };
  const library = { function: 'invoke', url: 'http://app/vendor.js', line: 1, column: 1, source: { file: `deps/${'a'.repeat(64)}/node_modules/zone.js/zone.js`, line: 9, column: 1 } };
  const long = { ...error, message: 'falhou\n    at load (http://app/main.js:5:3)', detail: { stack: [library, frame, library] } };
  const short = (await call('session_logs', { session: SESSION }, { 'logs.query': [long] })).text;
  assert.match(short, /falhou\n {4}em load \(src\/app\/api\.ts:12:9\)\n {4}em \(mais 2 de bibliotecas\)/, 'só o código da pessoa; o resto é contado');
  assert.doesNotMatch(short, /zone\.js| at load/);
  assert.match((await call('session_logs', { session: SESSION, detail: true }, { 'logs.query': [long] })).text, /em invoke \(node_modules\/zone\.js\/zone\.js:9:1\)/);
  assert.match((await call('session_logs', { session: SESSION }, { 'logs.query': [raw] })).text, /em load \(http:\/\/app\/main\.js:5:3\)[\s\S]*Sem source map servido pelo app/);
});

test('session_logs cabe no que o agente lê: corta a linha enorme e a resposta longa, sempre com o id que traz o resto', async () => {
  const event = (/** @type {number} */ at, /** @type {string} */ message) => ({ id: `0a1b2c3d${at}-0`, ts: '2026-01-01T10:00:00.000Z', channel: 'console', severity: 'info', message });
  const read = async (/** @type {any[]} */ events, args = {}) => (await call('session_logs', { session: SESSION, ...args }, { 'logs.query': events })).text;
  const huge = await read([event(1, 'x'.repeat(90000)), event(2, 'curta')]);
  assert.ok(huge.length < 2000);
  assert.match(huge, /inteiro com until: "0a1b2c3d1-0", limit: 1, detail: true/);
  assert.ok((await read([event(1, 'x'.repeat(90000))], { until: '0a1b2c3d1-0', limit: 1, detail: true })).length > 90000);
  const many = Array.from({ length: 9 }, (_, at) => event(at, `${at}`.repeat(5000)));
  const newest = await read(many, { detail: true });
  assert.match(newest, /^\(\d mais antigos ficaram fora .*until: "0a1b2c3d\d-0"\)/);
  assert.match(newest, /Último id: 0a1b2c3d8-0$/);
  const onward = await read(many, { detail: true, since: '0a1b2c300-0' });
  assert.match(onward, /Último id: 0a1b2c3d2-0 \(faltam 6: continue com since\)$/);
});

test('code_find mostra onde cada termo está, a pasta uma vez só, e diz o que não achou', async () => {
  const found = { projects: [{ project: 'loja', root: '/work/loja' }], results: [
    { term: '/pedidos', more: 2, places: [{ project: 'loja', file: 'src/app.routes.ts', line: 4, text: "path: 'pedidos'", why: 'define a rota' }] }, { term: 'Nada', more: 0, places: [] }] };
  const { seen, text } = await call('code_find', { session: SESSION, terms: ['/pedidos', 'Nada'] }, { 'code.find': found });
  assert.deepEqual(seen.find(item => item.channel === 'code.find').payload, { sessionId: SESSION, terms: ['/pedidos', 'Nada'] });
  assert.match(text, /^loja = \/work\/loja\n/);
  assert.match(text, /- loja src\/app\.routes\.ts:4 · define a rota\n {2}path: 'pedidos'\n {2}e mais 2 arquivos/);
  assert.match(text, /"Nada": não achei/);
});

test('session_summary diz a situação do app pelo que o Runner acompanha em cada plataforma', async () => {
  const summary = { total: 0, byChannel: {}, bySeverity: {}, consoleErrors: [], failedRequests: [], navigations: { count: 0 } };
  const appLine = async (/** @type {object} */ session) => (await call('session_summary', { session: SESSION }, { 'session.list': [{ id: SESSION, serverUrl: 'http://localhost:4201', ...session }], 'logs.summary': summary })).text.match(/^App: .*$/m)[0];
  const device = { platform: 'android', state: 'RUNNING', readiness: 'APP_LAUNCHED', appReady: 'UNVERIFIED', device: 'Pixel 8' };
  assert.equal(await appLine({ ...device, appStatus: 'OPEN' }), 'App: aberto em Pixel 8; endereço http://localhost:4201');
  assert.match(await appLine({ ...device, appStatus: 'CLOSED' }), /^App: .+ Para resolver: device_app /);
  assert.equal(await appLine({ ...device, state: 'STOPPED', appStatus: 'OPEN' }), 'App: a sessão não está mais em execução');
  assert.equal(await appLine({ platform: 'web', state: 'RUNNING', readiness: 'HTTP_READY', appReady: 'UNVERIFIED' }), 'App: ainda abrindo em http://localhost:4201');
});

test('session_summary pede ao núcleo o resumo do período filtrado e mostra navegações, erros e a marca para ler adiante', async () => {
  const navigated = { id: '0a1b2c3d9-0', ts: '2026-11-28T10:00:09.000Z', channel: 'runner', severity: 'info', code: 'APP_NAVIGATED', message: 'O app abriu localhost:4200/home' };
  const summary = { total: 5, from: '2026-11-28T10:00:01.000Z', to: '2026-11-28T10:00:09.000Z', byChannel: { runner: 2, console: 1, http: 2 }, bySeverity: { info: 3, warn: 1, error: 1 }, phase: events[0], consoleErrors: [events[1]], failedRequests: [events[3]], navigations: { count: 2, last: navigated }, lastId: navigated.id };
  const { seen, text } = await call('session_summary', { session: SESSION, since: '0a1b2c3d4-0', until: '0a1b2c3d9-0', host: 'api', statusMin: 400 }, { 'session.list': [{ id: SESSION, state: 'APP_READY', serverUrl: 'http://localhost:4200' }], 'logs.summary': summary });
  assert.deepEqual(seen.find(item => item.channel === 'logs.summary').payload, { sessionId: SESSION, since: '0a1b2c3d4-0', until: '0a1b2c3d9-0', host: 'api', statusMin: 400, minSeverity: 'debug' });
  assert.match(text, /^Sessão aaaaaaaa.*: APP_READY/);
  assert.match(text, /Etapa: Instalando o Node 18\.20\.2/);
  assert.match(text, /App: pronto em http:\/\/localhost:4200/);
  assert.match(text, /Eventos no período: 5 \(de 10:00:01 a 10:00:09\)/);
  assert.match(text, /Por origem: \{"runner":2,"console":1,"http":2\}/);
  assert.match(text, /O app carregou página 2 vezes no período \(recarga incluída\)\. Última: 0a1b2c3d9-0 10:00:09 runner info O app abriu localhost:4200\/home/);
  assert.match(text, /0a1b2c3d5-0 10:00:05 console error TypeError/);
  assert.match(text, /0a1b2c3d7-0 10:00:07 http warn POST 404 \/api\/login/);
  assert.doesNotMatch(text, /GET 200/);
  assert.match(text, /Último id: 0a1b2c3d9-0 \(use em since/);
  const coded = await call('session_summary', { session: SESSION }, { 'session.list': [{ id: SESSION, state: 'RUNNING', sourceMode: 'local', commit: { branch: 'develop' }, appVersion: '1.4.2' }], 'logs.summary': summary });
  assert.match(coded.text, /Código: develop · local · v1\.4\.2/);
  const quiet = await call('session_summary', { session: SESSION }, { 'session.list': [{ id: SESSION, state: 'RUNNING' }], 'logs.summary': { ...summary, navigations: { count: 0, last: null }, consoleErrors: [], failedRequests: [], lastId: null } });
  assert.match(quiet.text, /Nenhum carregamento de página registrado no período\./);
  assert.match(quiet.text, /\(nenhum\)/);
  assert.equal((await call('session_summary', { session: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }, { 'session.list': [], 'logs.summary': summary })).error, undefined);
});

test('session_logs leva os filtros de requisição e de período, mostra servidor e tamanho e, com detail, os objetos inteiros', async () => {
  const request = { id: '0a1b2c3d8-0', ts: '2026-11-28T10:00:08.000Z', channel: 'http', severity: 'warn', message: 'POST 401 /v1/login · 31 ms', detail: { method: 'POST', host: 'api.exemplo.com', status: 401, size: 2048 } };
  const logged = { id: '0a1b2c3d9-0', ts: '2026-11-28T10:00:09.000Z', channel: 'console', severity: 'info', message: 'Object { a: 1 }', detail: { args: [{ $o: 'Object', p: [['a', 1], ['self', { $: '[Circular]' }], ['list', { $a: 'Array', n: 1, p: [{ $: 'undefined' }] }]] }] } };
  const filters = { method: 'POST', host: 'api', statusMin: 400, statusMax: 499, failed: false, since: '0a1b2c3d4-0', until: '0a1b2c3d9-0', search: 'login', channel: ['http'], severity: 'warn' };
  const { seen, text } = await call('session_logs', { session: SESSION, ...filters, detail: true }, { 'logs.query': [request, logged] });
  assert.deepEqual(seen[0].payload, { sessionId: SESSION, channels: ['http'], minSeverity: 'warn', search: 'login', since: '0a1b2c3d4-0', until: '0a1b2c3d9-0', method: 'POST', host: 'api', statusMin: 400, statusMax: 499, failed: false, limit: 50 });
  assert.equal(text.split('\n')[0], '0a1b2c3d8-0 10:00:08 http warn POST 401 /v1/login · 31 ms · api.exemplo.com · 2 KB');
  assert.match(text, /\n {4}objeto 1: \{"a":1,"self":"\[Circular\]","list":\["undefined"\]\}\n/);
  const plain = await call('session_logs', { session: SESSION }, { 'logs.query': [logged] });
  assert.doesNotMatch(plain.text, /objeto 1:/);
});

test('session_logs com detail mostra cada objeto do console à parte, grande em várias linhas, e o JSON que veio como texto já aberto', async () => {
  const body = JSON.stringify({ items: Array.from({ length: 6 }, (_, at) => ({ id: at, name: `item ${at}` })) });
  const logged = { id: '0a1b2c3d9-1', ts: '2026-11-28T10:00:09.000Z', channel: 'console', severity: 'info', message: 'resposta', detail: { args: ['resposta', { $o: 'Object', p: [['ok', true], ['body', body]] }] } };
  const { text } = await call('session_logs', { session: SESSION, detail: true }, { 'logs.query': [logged] });
  assert.match(text, /\n {4}objeto 1: resposta\n/);
  assert.match(text, /\n {4}objeto 2: \{\n {6}"ok": true,\n {6}"body": \{\n {8}"items": \[\n/);
  assert.doesNotMatch(text, /\\"items\\"/);
});

test('session_plan mostra a ação de cada pendência e os passos que a sessão executa', async () => {
  const action = { kind: 'install-tool', installId: 'node', version: '20.11.1', label: 'Instalar Node' };
  const { text } = await call('session_plan', { project: 'p', environment: 'dev', platform: 'web' }, { 'session.plan': { status: 'BLOCKED', planDigest: null, items: [{ id: 'node', status: 'blocked', code: 'NODE_RUNTIME_MISSING', message: 'Node 20.11.1 não instalado', action }],
    pipeline: { steps: ['npm ci'], start: 'npm run start' } } });
  assert.deepEqual(JSON.parse(text), { status: 'BLOCKED', pending: [{ id: 'node', status: 'blocked', code: 'NODE_RUNTIME_MISSING', message: 'Node 20.11.1 não instalado', action }], pipeline: { steps: ['npm ci'], start: 'npm run start' } });
});

test('o agente recebe os avisos de versão que a tela mostra, sem que virem pendência', async () => {
  const notices = [{ code: 'IOS_SCENES_ADOPTED', severity: 'info', message: 'Este projeto ainda não está pronto para o iOS 27.', guide: 'https://example.com/guia' }];
  const plan = await call('session_plan', { project: 'p', environment: 'dev', platform: 'ios' }, { 'session.plan': { status: 'READY', planDigest: 'a'.repeat(64), items: [{ id: 'platform', status: 'ok', message: 'ok', notices }] } });
  assert.deepEqual(JSON.parse(plan.text), { status: 'READY', planDigest: 'a'.repeat(64), pending: [], notices });
  const projects = { summary: '2 projetos ainda não estão prontos para o iOS 27', groups: [] };
  const checked = await call('prerequisites_check', {}, { 'doctor.run': { prerequisites: [{ id: 'xcode', status: 'ok', message: 'ok', projects }] } });
  assert.deepEqual(JSON.parse(checked.text), { ready: true, pending: [], projects: [projects] });
});

test('o MCP diz em uma linha o que é cada pendência, com o nome e o host do download das dependências', async () => {
  const what = 'O Runner baixa as dependências do projeto do registro npm configurado (registry.example.invalid).';
  const plan = await call('session_plan', { project: 'p', environment: 'dev', platform: 'web' }, { 'session.plan': { status: 'BLOCKED', planDigest: null, items: [{ id: 'registry', status: 'blocked', code: 'REGISTRY_UNREACHABLE', message: 'registry.example.invalid não respondeu. Se ele fica numa rede privada (da empresa, por VPN), conecte-se a ela; senão confira a internet.', what }] } });
  assert.equal(JSON.parse(plan.text).pending[0].what, what);
  const checked = await call('prerequisites_check', {}, { 'doctor.run': { prerequisites: [{ id: 'registry', status: 'warn', message: 'Nenhum token salvo.', what }] } });
  assert.equal(JSON.parse(checked.text).pending[0].what, what);
});

test('o ciclo sem a janela: pré-requisitos, instalação, versões do projeto, aparelho, nova rodada e artefato falam com os canais do núcleo', async () => {
  const doctor = { prerequisites: [{ id: 'git', status: 'ok', message: 'Git disponível.' }, { id: 'jdk', status: 'missing', message: 'Java não encontrado.', action: 'Use o botão', prerequisite: { installId: 'jdk', url: 'https://adoptium.net' } },
    { id: 'registry', status: 'warn', message: 'Nenhum token salvo.', action: 'Se precisar, informe' }] };
  const checked = await call('prerequisites_check', {}, { 'doctor.run': doctor });
  assert.deepEqual(checked.seen, [{ channel: 'doctor.run', payload: {} }, { channel: 'doctor.updates', payload: {} }]);
  assert.deepEqual(JSON.parse(checked.text), { ready: false, pending: [{ id: 'jdk', status: 'missing', message: 'Java não encontrado.', action: 'Use o botão', install: 'jdk', link: 'https://adoptium.net' }, { id: 'registry', status: 'warn', message: 'Nenhum token salvo.', action: 'Se precisar, informe' }] });
  const newer = { updates: [{ id: 'xcode', current: '26.5', latest: '27.3', installId: 'xcode-update' }] };
  assert.deepEqual(JSON.parse((await call('prerequisites_check', {}, { 'doctor.run': { prerequisites: [doctor.prerequisites[0]] }, 'doctor.updates': newer })).text), { ready: true, pending: [], updates: [{ id: 'xcode', current: '26.5', latest: '27.3', install: 'xcode-update' }] });

  const installed = await call('prerequisite_install', { id: 'node', version: '20.11.1' }, { 'doctor.install': { id: 'node', version: '20.11.1', status: 'installed' } });
  assert.deepEqual(installed.seen[0], { channel: 'doctor.install', payload: { id: 'node', version: '20.11.1', wait: true } });
  assert.equal(installed.text, 'node: Instalado.');
  assert.match((await call('prerequisite_install', { id: 'jdk' }, { 'doctor.install': { status: 'started' } })).text, /Ainda instalando\. Chame de novo/);
  const code = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual((await call('prerequisite_install', { id: 'android-sdk' }, { 'doctor.install': { status: 'installed' } })).seen[0].payload, { id: 'android-sdk', wait: true }, 'o agente nunca manda o aceite das licenças: quem decide é o núcleo, com a pessoa');
  assert.deepEqual((await call('prerequisite_install', { id: 'android-emulator', confirm: code }, { 'doctor.install': { status: 'installed' } })).seen[0].payload, { id: 'android-emulator', confirm: code, wait: true });
  assert.deepEqual((await call('prerequisite_install', { id: 'android-sdk', cancel: true }, { 'doctor.install': { status: 'cancelling' } })).seen[0].payload, { id: 'android-sdk', action: 'cancel' });
  const failed = await call('prerequisite_install', { id: 'jdk' }, { 'doctor.install': { status: 'failed', code: 'TOOLCHAIN_INSTALL_FAILED' } });
  assert.equal(failed.error, true); assert.match(failed.text, /^TOOLCHAIN_INSTALL_FAILED: /);

  const options = await call('project_options', { project: 'mob', ref: 'develop' }, {
    'git.branches': { current: { name: 'main', dirty: true }, changes: 3, branches: [{ name: 'develop', subject: 'feat', unpushed: true }, { name: 'main', subject: 'fix', unpushed: false }], tags: [{ name: 'v1.0.0' }] },
    'session.options': { stages: { dev: { description: 'Desenvolvimento' } }, platforms: { web: {}, ios: null, android: {} }, variants: [], contract: { names: { environments: { dev: 'Dev' }, variants: { a: 'A' } }, availability: { dev: ['web'] }, provides: null, requires: [{ name: 'api' }] } },
    'session.linkable': [{ name: 'api', providers: [{ repositoryId: 'api', running: [{ id: 's', port: 4300 }] }] }] });
  assert.deepEqual(options.seen.map(item => item.channel).sort(), ['git.branches', 'session.linkable', 'session.options']);
  assert.deepEqual(options.seen.find(item => item.channel === 'session.options').payload, { repositoryId: 'mob', sourceMode: 'ref', ref: 'develop' });
  assert.deepEqual(JSON.parse(options.text), { current: { name: 'main', dirty: true }, changes: 3, branches: [{ name: 'develop', subject: 'feat', unpushed: true }, { name: 'main', subject: 'fix' }], tags: ['v1.0.0'],
    environments: [{ id: 'dev', name: 'Dev', description: 'Desenvolvimento' }], platforms: ['web', 'android'], variants: { a: 'A' }, availability: { dev: ['web'] }, requires: [{ name: 'api' }],
    linkable: [{ name: 'api', providers: [{ repositoryId: 'api', running: [{ id: 's', port: 4300 }] }] }] });
  assert.deepEqual((await call('project_options', { project: 'mob', find: 'abc1234' }, { 'git.branches': { commit: null } })).seen, [{ channel: 'git.branches', payload: { repositoryId: 'mob', find: 'abc1234' } }]);
  assert.match((await call('project_options', { project: 'zzz' }, { 'git.branches': { branches: [], tags: [] }, 'session.options': null, 'session.linkable': [] })).text, /Não achei o projeto "zzz"/);
  assert.match((await call('project_options', { project: 'mob' }, { 'git.branches': { branches: [], tags: [] }, 'session.options': null, 'session.linkable': [] })).text, /não tem configuração/);

  const booted = await call('devices_boot', { platform: 'android', device: 'avd:Pixel_8' }, { 'devices.list': [{ id: 'avd:Pixel_8', name: 'Pixel_8', state: 'BOOTABLE' }], 'devices.boot': { id: 'emulator-5554', name: 'Pixel_8', state: 'ATTACHED' } });
  assert.deepEqual(booted.seen.at(-1), { channel: 'devices.boot', payload: { platform: 'android', device: 'avd:Pixel_8' } });
  assert.deepEqual(JSON.parse(booted.text), { id: 'emulator-5554', name: 'Pixel_8', state: 'ATTACHED' });

  const models = await call('devices_list', { platform: 'ios', models: true }, { 'devices.models': { models: [{ id: 'type', name: 'iPhone 17 Pro', family: 'iPhone', size: '402 × 874', systems: ['rt'] }], systems: [{ id: 'rt', name: 'iOS 26.5' }] } });
  assert.deepEqual(models.seen, [{ channel: 'devices.models', payload: { platform: 'ios' } }]);
  assert.equal(JSON.parse(models.text).models[0].size, '402 × 874');
  assert.deepEqual((await call('devices_list', { platform: 'ios' }, { 'devices.list': [] })).seen, [{ channel: 'devices.list', payload: { platform: 'ios' } }]);
  const made = await call('devices_create', { platform: 'android', model: 'pixel_8', system: 'system-images;android-35;google_apis;arm64-v8a' }, { 'devices.create': { id: 'avd:mobile-runner-pixel_8-api35', name: 'mobile-runner-pixel_8-api35' } });
  assert.deepEqual(made.seen, [{ channel: 'devices.create', payload: { platform: 'android', model: 'pixel_8', system: 'system-images;android-35;google_apis;arm64-v8a' } }]);
  assert.deepEqual(JSON.parse(made.text), { id: 'avd:mobile-runner-pixel_8-api35', name: 'mobile-runner-pixel_8-api35' });
  assert.deepEqual((await call('devices_delete', { platform: 'android', device: 'avd:mobile-runner-pixel_8-api35' }, { 'devices.list': [{ id: 'avd:mobile-runner-pixel_8-api35', name: 'Pixel 8', state: 'BOOTABLE' }], 'devices.delete': { id: 'avd:mobile-runner-pixel_8-api35' } })).seen.slice(-1), [{ channel: 'devices.delete', payload: { platform: 'android', device: 'avd:mobile-runner-pixel_8-api35' } }]);
  assert.match((await handleMessage(rpc('tools/call', { name: 'devices_delete', arguments: { platform: 'android', device: 'avd:Pixel_8' } }), async () => { throw Object.assign(new Error(), { code: 'DEVICE_NOT_OWN' }); }, '')).result.content[0].text, /^DEVICE_NOT_OWN: O Runner só apaga os aparelhos que ele mesmo criou\./);
  const outside = await call('device_open_outside', { session: SESSION }, { 'device.openOutside': { opened: true } });
  assert.deepEqual(outside.seen, [{ channel: 'device.openOutside', payload: { sessionId: SESSION } }]);
  assert.deepEqual((await call('device_open_outside', { session: SESSION, restart: true }, { 'device.openOutside': { opened: true, restarted: true } })).seen, [{ channel: 'device.openOutside', payload: { sessionId: SESSION, restart: true } }]);
  assert.match((await handleMessage(rpc('tools/call', { name: 'device_open_outside', arguments: { session: SESSION } }), async () => { throw Object.assign(new Error(), { code: 'DEVICE_RESTART_REQUIRED' }); }, '')).result.content[0].text, /^DEVICE_RESTART_REQUIRED: .*reinicia com janela.*restart: true/);

  const rerun = await call('session_rerun', { session: SESSION }, { 'session.rerun': { started: { id: 'n', state: 'STARTING' } } });
  assert.deepEqual(rerun.seen[0], { channel: 'session.rerun', payload: { sessionId: SESSION } });
  const same = await call('session_rerun', { session: SESSION }, { 'session.rerun': { started: { id: 'ja', state: 'RUNNING', existing: true } } });
  assert.deepEqual(JSON.parse(same.text), { started: { id: 'ja', state: 'RUNNING', existing: true }, note: 'Já havia uma sessão igual em andamento: devolvi ela em vez de abrir outra.' });
  assert.equal(JSON.parse(rerun.text).note, undefined);
  assert.match((await handleMessage(rpc('tools/call', { name: 'session_rerun', arguments: { session: SESSION } }), async () => { throw Object.assign(new Error(), { code: 'RERUN_UNAVAILABLE' }); }, '')).result.content[0].text, /^RERUN_UNAVAILABLE: .*session_plan/);

  const artifact = await call('session_artifact', { session: SESSION }, { 'session.list': [{ id: SESSION, artifact: { name: 'app.apk', kind: 'apk', appId: 'br.app', bytes: 10, sha256: 'ab' } }], 'artifact.reveal': { file: '/dados/artifacts/app.apk' } });
  assert.deepEqual(JSON.parse(artifact.text), { file: '/dados/artifacts/app.apk', name: 'app.apk', kind: 'apk', appId: 'br.app', bytes: 10, sha256: 'ab' });
});

test('paridade: criar, apagar, listar modelos e abrir fora do Runner são os mesmos canais na janela e no agente, com esquema', async () => {
  const { channels } = await import('../../../../electron/ipc/channels/ipc-channels.mjs');
  const { validators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  for (const channel of ['devices.models', 'devices.create', 'devices.delete', 'device.openOutside']) {
    assert.ok(agentChannels.has(channel), `${channel} no agente`);
    assert.ok(channels.includes(channel), `${channel} na janela`);
    assert.equal(typeof validators[channel], 'function', `${channel} com esquema`);
  }
  assert.equal(validators['devices.models']({ platform: 'ios' }), true);
  assert.equal(validators['devices.create']({ platform: 'android', model: 'Pixel 9', system: 'system-images;android-35;google_apis;arm64-v8a' }), true);
  assert.equal(validators['devices.create']({ platform: 'ios', model: 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro', system: 'com.apple.CoreSimulator.SimRuntime.iOS-26-5' }), true);
  for (const bad of [{ platform: 'web', model: 'a', system: 'b' }, { platform: 'android', model: 'a' }, { platform: 'android', model: 'a|b', system: 'b' }, { platform: 'android', model: 'a', system: 'b', extra: 1 }]) assert.equal(validators['devices.create'](bad), false, JSON.stringify(bad));
  assert.equal(validators['devices.delete']({ platform: 'ios', device: 'AAAAAAAA-0000-0000-0000-000000000001' }), true);
  assert.equal(validators['devices.delete']({ platform: 'ios', device: 'a b' }), false);
  assert.equal(validators['device.openOutside']({ sessionId: SESSION }), true);
  assert.equal(validators['device.openOutside']({ sessionId: SESSION, restart: true }), true);
  for (const bad of [{}, { sessionId: 'x' }, { sessionId: SESSION, restart: 'sim' }, { sessionId: SESSION, device: 'emulator-5554' }]) assert.equal(validators['device.openOutside'](bad), false, JSON.stringify(bad));
  const used = new Set(tools.filter(tool => ['devices_list', 'devices_create', 'devices_delete', 'device_open_outside'].includes(tool.name)).map(tool => tool.name));
  assert.equal(used.size, 4);
  assert.equal(tools.find(tool => tool.name === 'devices_delete').annotations.destructiveHint, true);
});

test('session_stop diz quem usava a sessão: por padrão os apps passam ao endereço publicado e seguem; com users "stop" eles param também', async () => {
  const answers = { 'session.list': [{ id: SESSION, state: 'RUNNING' , usedBy: [{ id: 'h1', repositoryId: 'portal' }] },
    { id: 'h1', state: 'RUNNING', platform: 'android', links: [{ repositoryId: 'carrinho', sessionId: SESSION, source: 'local' }] }], 'session.stop': { id: SESSION, state: 'STOPPING' }, 'session.relink': {} };
  const published = await call('session_stop', { session: SESSION }, answers);
  assert.deepEqual(published.seen.filter(item => item.channel !== 'session.list').map(item => [item.channel, item.payload]),
    [['session.relink', { sessionId: 'h1', repositoryId: 'carrinho', source: 'published', reason: 'stopped-by-you' }], ['session.stop', { sessionId: SESSION }]]);
  assert.match(published.text, /h1 \(android\).*seguem rodando com o endereço publicado/);
  const both = await call('session_stop', { session: SESSION, users: 'stop' }, answers);
  assert.deepEqual(both.seen.filter(item => item.channel === 'session.stop').map(item => item.payload.sessionId), ['h1', SESSION]);
  assert.match(both.text, /foram parados também/);
  const alone = await call('session_stop', { session: SESSION }, { 'session.list': [{ id: SESSION, state: 'RUNNING' }], 'session.stop': { id: SESSION, state: 'STOPPING' } });
  assert.doesNotMatch(alone.text, /Usada por/);
});

test('paridade: trocar a ligação de um projeto entre o código dele e o endereço publicado é o mesmo canal na janela e no agente, e o pedido informal acha o projeto', async () => {
  const { channels } = await import('../../../../electron/ipc/channels/ipc-channels.mjs');
  const { validators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  assert.ok(agentChannels.has('session.relink') && channels.includes('session.relink') && typeof validators['session.relink'] === 'function');
  const answers = { 'session.list': [{ id: SESSION, state: 'RUNNING', links: [{ repositoryId: 'pagamentos-mfe', sessionId: 'p1', source: 'local' }, { repositoryId: 'carrinho', sessionId: 'p2', source: 'local' }] }],
    'catalog.list': [{ id: 'pagamentos-mfe', checkoutPath: '/x/pagamentos', manifest: { displayName: 'Pagamentos' } }, { id: 'carrinho', checkoutPath: '/x/carrinho', manifest: { displayName: 'Carrinho' } }],
    'session.relink': { id: SESSION, links: [{ repositoryId: 'pagamentos-mfe', source: 'published' }] } };
  const published = await call('session_link', { session: SESSION, project: 'pagamentos', source: 'published' }, answers);
  assert.deepEqual(published.seen.at(-1), { channel: 'session.relink', payload: { sessionId: SESSION, repositoryId: 'pagamentos-mfe', source: 'published' } });
  assert.match(published.text, /endereço publicado.*continua rodando.*session_stop/s);
  const back = await call('session_link', { session: SESSION, project: 'PAGAMENTOS', source: 'local' }, { ...answers, 'session.relink': { id: SESSION, links: [{ repositoryId: 'pagamentos-mfe', source: 'local' }] } });
  assert.match(back.text, /usa o seu código/);
  const unknown = await call('session_link', { session: SESSION, project: 'loja', source: 'published' }, answers);
  assert.match(unknown.text, /Projeto ligado "loja" não existe.*Opções: pagamentos-mfe \(Pagamentos\); carrinho \(Carrinho\)/);
  assert.equal(unknown.seen.some(item => item.channel === 'session.relink'), false);
  assert.equal((await call('session_link', { session: SESSION, project: 'pagamentos', source: 'outro' }, answers)).seen.some(item => item.channel === 'session.relink'), false);
  assert.match((await call('session_link', { session: 'outra', project: 'pagamentos', source: 'local' }, answers)).text, /Não achei a sessão "outra"/);
});

test('os canais novos do agente existem no socket e os esquemas aceitam o que as ferramentas mandam e recusam o resto', async () => {
  const { validators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  for (const channel of ['logs.summary', 'devices.boot', 'doctor.install', 'session.options', 'git.branches', 'artifact.reveal', 'session.rerun', 'session.relink']) assert.ok(agentChannels.has(channel), channel);
  assert.equal(validators['logs.query']({ sessionId: SESSION, channels: ['http'], until: '0a1b2c3d9-0', method: 'GET', host: 'api', statusMin: 400, statusMax: 599, failed: true, limit: 50 }), true);
  assert.equal(controlValidators['logs.summary']({ sessionId: SESSION, since: '0a1b2c3d9-0', host: 'api' }), true);
  for (const payload of [{ sessionId: SESSION, method: 'TRACE' }, { sessionId: SESSION, statusMin: 99 }, { sessionId: SESSION, limit: 5 }, { sessionId: SESSION, host: '' }]) assert.equal(controlValidators['logs.summary'](payload), false, JSON.stringify(payload));
  assert.equal(validators['logs.query']({ sessionId: SESSION, statusMax: 600 }), false);
  assert.equal(controlValidators['devices.boot']({ platform: 'android', device: 'avd:Pixel_8' }), true);
  for (const payload of [{ platform: 'android' }, { platform: 'web', device: 'x' }, { platform: 'ios', device: 'a b' }]) assert.equal(controlValidators['devices.boot'](payload), false, JSON.stringify(payload));
  assert.equal(validators['doctor.install']({ id: 'jdk', version: '21', wait: true }), true);
  assert.equal(validators['doctor.install']({ id: 'android-sdk', acceptLicenses: true, wait: true }), true);
  assert.equal(validators['doctor.install']({ id: 'android-sdk', wait: true }), false);
});

test('device_capabilities, device_observe, device_act e device_wait falam com os canais do núcleo e respondem em texto curto', async () => {
  const answers = {
    'device.capabilities': { platform: 'web', state: 'ready', ops: { tap: { via: 'web' }, press: { via: 'web', degraded: true, reason: 'Início não existe no navegador.' }, swipe: { via: null, reason: 'Sem gestos.' } } },
    'device.observe': { obs: 3, text: 'obs 3 · web · 400x800 · 1 nós\n[e1] button "Entrar" 10,100 100x40 web', screenshot: 'UE5H' },
    'device.act': { ok: true, resumo: 'Tocou em "Entrar"', mudou: false, obs: 3 },
    'device.wait': { ok: true, achado: 'button "Pronto"' },
  };
  const capabilities = await call('device_capabilities', { session: SESSION }, answers);
  assert.deepEqual(capabilities.seen[0], { channel: 'device.capabilities', payload: { sessionId: SESSION, window: true } }, 'o agente pede a janela: é o único que a lê');
  assert.equal(capabilities.text, ['Plataforma web · estado ready', 'tap: web', 'press: web (limitado: Início não existe no navegador.)', 'swipe: indisponível (Sem gestos.)'].join('\n'));
  const observe = await handleMessage(rpc('tools/call', { name: 'device_observe', arguments: { session: SESSION, query: { text: 'Entrar' }, maxNodes: 50, screenshot: true } }), async (channel, payload) => { assert.deepEqual([channel, payload], ['device.observe', { sessionId: SESSION, query: { text: 'Entrar' }, maxNodes: 50, screenshot: true }]); return answers[channel]; }, '');
  assert.deepEqual(observe.result.content, [{ type: 'text', text: answers['device.observe'].text }, { type: 'image', data: 'UE5H', mimeType: 'image/png' }]);
  const act = await call('device_act', { session: SESSION, action: 'tap', ref: 'e1', obs: 3 }, answers);
  assert.deepEqual(act.seen[0], { channel: 'device.act', payload: { sessionId: SESSION, action: 'tap', ref: 'e1', obs: 3 } });
  assert.equal(act.text, 'Tocou em "Entrar". A tela não mudou. obs 3');
  assert.equal((await call('device_wait', { session: SESSION, for: { text: 'Pronto' } }, answers)).text, 'Pronto. Achado: button "Pronto".');
  assert.equal((await call('device_act', { session: SESSION, action: 'tap', target: 'Entrar', expect: 'Início' }, { 'device.act': { ok: true, resumo: 'Tocou em "Entrar"', mudou: true, entrou: ['Início'], saiu: ['CPF'], titulo: 'Início', esperado: true, obs: 3 } })).text,
    'Tocou em "Entrar". A tela mudou. Entrou: "Início". Saiu: "CPF". O esperado apareceu. Título: "Início". obs 3');
  const steps = [{ action: 'type', target: 'CPF', text: '1' }, { action: 'tap', target: 'Entrar', expect: 'Início' }, { wait: { text: 'Pedidos' } }];
  const flow = await call('device_flow', { session: SESSION, steps }, { 'device.flow': { ok: false, passos: [{ passo: 1, ok: true, resumo: 'Digitou no campo CPF', ms: 1200 }, { passo: 2, ok: false, ask: 'NOT_FOUND', ms: 300 }], parou: { passo: 2, motivo: 'NOT_FOUND', options: [{ id: 'e3', name: 'button "Continuar"' }] }, faltaram: 1, ms: 1500, tela: 'obs 4' } });
  assert.deepEqual(flow.seen[0], { channel: 'device.flow', payload: { sessionId: SESSION, steps } });
  assert.equal(flow.text, 'Parou no passo 2: o elemento não está na tela (NOT_FOUND). Opções: [e3] button "Continuar". 1 passo não foi feito.\n1. Digitou no campo CPF. (1,2 s)\n2. Não feito (0,3 s)\nTela agora:\nobs 4');
  const checked = await call('device_flow', { session: SESSION, steps, check: 'Entrar' }, { 'device.flow': { ok: false, passos: [{ passo: 1, ok: true, resumo: 'Tocou em "Entrar"', ms: 100 }], parou: { passo: 1, motivo: 'OTHER_ENDING', apareceu: 'Atenção!' }, faltaram: 2, ms: 100, tela: 'obs 4',
    conferencia: { name: 'Entrar', ok: false, proof: 'capturas/a.png' }, problemas: { errors: [], requests: [{ id: '0a-1', ts: '2026-01-01T10:00:00.000Z', channel: 'http', severity: 'warn', message: 'POST 401 /entrar · 9 ms', detail: { host: 'api' } }] } } });
  assert.equal(checked.seen[0].payload.check, 'Entrar');
  assert.match(checked.text, /^Parou no passo 1: veio outro final[^\n]*Apareceu: "Atenção!"\. 2 passos não foram feitos\.\nConferência "Entrar": reprovada, já no relatório com o print\./);
  assert.match(checked.text, /O app registrou durante os passos:\n0a-1 10:00:00 http warn POST 401 \/entrar/);
  assert.equal(controlValidators['device.flow']({ sessionId: SESSION, steps, check: 'Entrar' }), true);
  assert.equal(controlValidators['device.flow']({ sessionId: SESSION, steps }), true);
  assert.equal(controlValidators['device.flow']({ sessionId: SESSION, steps: [{ action: 'tap', wait: { idle: true } }] }), false);
  assert.equal(controlValidators['device.flow']({ sessionId: SESSION, steps: [{ action: 'tap', target: 'x', confirm: 'y' }] }), false);
  assert.match((await call('device_wait', { session: SESSION, for: { text: 'x' } }, { 'device.wait': { ok: false, motivo: 'TIMEOUT', resumo: 'text|Início' } })).text, /^TIMEOUT\. Última leitura:\ntext\|Início/);
});

test('device_act leva ao núcleo cada ação e cada tecla do catálogo, e device_app relaunch o ciclo do app', async () => {
  const answers = { 'device.act': { ok: true, resumo: 'feito', obs: 4 }, 'device.operate': { ok: true, resumo: 'App aberto de novo' } };
  const sent = [
    { action: 'long_press', ref: 'e2', obs: 4 }, { action: 'clear', ref: 'e3', obs: 4 }, { action: 'navigate', url: 'https://example.test/' },
    ...['home', 'back', 'apps', 'enter', 'delete', 'tab', 'escape', 'forward', 'reload'].map(key => ({ action: 'press', key })),
  ];
  for (const args of sent) {
    const result = await call('device_act', { session: SESSION, ...args }, answers);
    assert.deepEqual(result.seen[0], { channel: 'device.act', payload: { sessionId: SESSION, ...args } });
    assert.equal(result.error, undefined);
  }
  const relaunch = await call('device_app', { session: SESSION, op: 'relaunch' }, answers);
  assert.equal(relaunch.seen[0].channel, 'device.operate');
  assert.deepEqual(relaunch.seen[0].payload, { sessionId: SESSION, kind: 'app', op: 'relaunch', params: {} });
});

test('os esquemas das ferramentas de controle e os do núcleo aceitam as mesmas ações e recusam o mesmo lixo', () => {
  const act = tools.find(tool => tool.name === 'device_act').inputSchema.properties;
  for (const action of act.action.enum) assert.equal(controlValidators['device.act']({ sessionId: SESSION, action }), true, action);
  for (const key of act.key.enum) assert.equal(controlValidators['device.act']({ sessionId: SESSION, action: 'press', key }), true, key);
  assert.equal(controlValidators['device.act']({ sessionId: SESSION, action: 'shell' }), false);
  assert.equal(controlValidators['device.act']({ sessionId: SESSION, action: 'tap', ref: 'e1; rm' }), false);
  assert.equal(controlValidators['device.act']({ sessionId: SESSION, action: 'scroll', direction: 'down', until: { text: 'Fim' }, maxScrolls: 31 }), false);
  assert.equal(controlValidators['device.act']({ sessionId: SESSION, action: 'drag', ref: 'e1', to: { x: 1, y: 2 } }), true);
  assert.equal(controlValidators['device.act']({ sessionId: SESSION, action: 'tap', extra: 1 }), false);
  assert.equal(controlValidators['device.observe']({ sessionId: SESSION, maxNodes: 1001 }), false);
  assert.equal(controlValidators['device.observe']({ sessionId: SESSION, query: { text: 'a' }, source: ['web', 'ocr'], format: 'json' }), true);
  assert.equal(controlValidators['device.wait']({ sessionId: SESSION, for: {} }), false);
  assert.equal(controlValidators['device.wait']({ sessionId: SESSION, for: { idle: true }, timeoutMs: 60001 }), false);
  assert.equal(controlValidators['device.wait']({ sessionId: SESSION, for: { url: '/consultas' }, timeoutMs: 60000 }), true);
  assert.equal(controlValidators['device.capabilities']({ sessionId: 'x' }), false);
  for (const name of ['device_capabilities', 'device_observe', 'device_act', 'device_wait']) assert.ok(tools.find(tool => tool.name === name).inputSchema.required.includes('session'));
});

test('recusa do núcleo chega ao agente com a frase do produto e o motivo', async () => {
  const unsupported = await handleMessage(rpc('tools/call', { name: 'device_act', arguments: { session: SESSION, action: 'swipe', direction: 'up' } }), async () => { throw Object.assign(new Error(), { code: 'OPERATION_UNSUPPORTED', reason: 'Gestos de dedo não existem aqui.' }); }, '');
  assert.match(unsupported.result.content[0].text, /^OPERATION_UNSUPPORTED: Esta operação não existe .* Motivo: Gestos de dedo não existem aqui\.$/);
  const stale = await handleMessage(rpc('tools/call', { name: 'device_act', arguments: { session: SESSION, action: 'tap', ref: 'e1' } }), async () => { throw Object.assign(new Error(), { code: 'STALE_REF' }); }, '');
  assert.match(stale.result.content[0].text, /^STALE_REF: Esse elemento não está mais na tela\. Observe a tela de novo com device_observe/);
});

test('o agente não aprova o que apaga dados: o canal do sim da pessoa só existe na janela e só aceita o pedido que a janela mostrou', async () => {
  const { validators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  const { channels } = await import('../../../../electron/ipc/channels/ipc-channels.mjs');
  assert.equal(agentChannels.has('device.approve'), false);
  assert.ok(channels.includes('device.approve'));
  const id = '11111111-1111-4111-8111-111111111111', sessionId = '33333333-3333-4333-8333-333333333333';
  assert.equal(validators['device.approve']({ sessionId, id, allow: true }), true);
  for (const bad of [{ sessionId, id }, { sessionId, id: 'qualquer', allow: true }, { sessionId, id, allow: 'sim' }, { sessionId, id, allow: true, token: 'x' }]) assert.equal(validators['device.approve'](bad), false);
  assert.equal(validators['device.capabilities']({ sessionId }), true);
  assert.equal(validators['device.capabilities']({ sessionId, window: true }), true);
  assert.equal(validators['device.capabilities']({ sessionId, window: 'sim' }), false);
  assert.equal(validators['device.approve']({ id, allow: true }), true, 'o pedido sem sessão (licenças do Android SDK) também é só da janela');
});

test('o agente não aceita as licenças do Android SDK sozinho: o esquema do agente só leva o código que a pessoa aprovou', async () => {
  const { agentValidators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  const code = '11111111-1111-4111-8111-111111111111';
  const valid = agentValidators['doctor.install'];
  for (const ok of [{ id: 'android-sdk' }, { id: 'android-sdk', confirm: code, wait: true }, { id: 'android-sdk', action: 'cancel' }, { id: 'jdk', version: '21' }]) assert.equal(valid(ok), true, JSON.stringify(ok));
  for (const bad of [{ id: 'android-sdk', acceptLicenses: true }, { id: 'android-emulator', acceptLicenses: true, confirm: code }, { id: 'android-sdk', confirm: 'qualquer' }, { id: 'android-sdk', apiLevel: 36 }]) assert.equal(valid(bad), false, JSON.stringify(bad));
});

test('campo com nome em português ou sinônimo vira o campo certo; campo sem par vira pergunta, sem erro e sem rodar', async () => {
  const seen = [];
  const call = async channel => { seen.push(channel); if (channel === 'catalog.list') return REGISTRY; throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' }); };
  const mapped = await handleMessage(rpc('tools/call', { name: 'session_plan', arguments: { projeto: 'app', ambiente: 'dev', plataforma: 'navegador' } }), call, '9.9.9');
  assert.equal(seen.includes('session.plan'), true);
  assert.equal(mapped.result.content[0].text.startsWith('RUNNER_IO_FAILURE'), true);
  seen.length = 0;
  const unknown = await handleMessage(rpc('tools/call', { name: 'session_plan', arguments: { project: 'app', environment: 'dev', platform: 'web', cor: 'azul' } }), call, '9.9.9');
  assert.equal(seen.includes('session.plan'), false);
  assert.equal(unknown.result.isError, undefined);
  assert.match(unknown.result.content[0].text, /o campo "cor" não existe aqui.*Campos: project \(obrigatório\)/s);
});

test('as ferramentas do inspetor levam os argumentos ao núcleo com o id da sessão e devolvem a resposta', async () => {
  const dom = await call('inspector_dom', { session: SESSION, selector: '#alvo', properties: ['color'] }, { 'inspector.dom': { total: 1, items: [{ tag: 'h1', computed: { color: 'rgb(255, 0, 0)' } }] } });
  assert.deepEqual(dom.seen.find(item => item.channel === 'inspector.dom').payload, { sessionId: SESSION, selector: '#alvo', properties: ['color'] });
  assert.match(dom.text, /rgb\(255, 0, 0\)/);
  const storage = await call('inspector_storage', { session: SESSION, kind: 'local' }, { 'inspector.storage': { kind: 'local', items: [{ key: 'chave', value: 'valor' }] } });
  assert.deepEqual(storage.seen.find(item => item.channel === 'inspector.storage').payload, { sessionId: SESSION, kind: 'local' });
  const saved = await call('inspector_storage', { session: SESSION, kind: 'local', action: 'set', key: 'tema', value: '' }, { 'inspector.storage': { kind: 'local', key: 'tema', saved: true } });
  assert.deepEqual(saved.seen.find(item => item.channel === 'inspector.storage').payload, { sessionId: SESSION, kind: 'local', action: 'set', key: 'tema', value: '' });
  const store = await call('inspector_store', { session: SESSION, state: 2, previous: 1 }, { 'inspector.store': { available: true, actions: [], last: 2 } });
  assert.deepEqual(store.seen.find(item => item.channel === 'inspector.store').payload, { sessionId: SESSION, state: 2, previous: 1 });
  const sql = await call('inspector_storage', { session: SESSION, kind: 'sqlite', action: 'query', database: 'app.db', sql: 'SELECT 1' }, { 'inspector.storage': { kind: 'sqlite', columns: ['1'], rows: [{ 1: 1 }], offset: 0, more: false } });
  assert.deepEqual(sql.seen.find(item => item.channel === 'inspector.storage').payload, { sessionId: SESSION, kind: 'sqlite', action: 'query', database: 'app.db', sql: 'SELECT 1' });
});

test('vários pedidos em um say: o que foi aplicado e o que falhou, com o motivo', async () => {
  const seen = [];
  const reply = await handleMessage(rpc('tools/call', { name: 'device_environment', arguments: { session: SESSION, say: 'deixa sem internet e fonte grande' } }), async (channel, payload) => {
    seen.push(`${payload.kind}.${payload.op}`);
    if (payload.op === 'font_scale') throw Object.assign(new Error(), { code: 'DEVICE_OPERATION_UNSUPPORTED' });
    return { ok: true, resumo: 'Mudou o modo sem rede' };
  }, '');
  assert.deepEqual(seen, ['network.offline', 'environment.font_scale']);
  assert.match(reply.result.content[0].text, /Aplicado:\nMudou o modo sem rede[\s\S]*Falhou:\nenvironment\.font_scale: DEVICE_OPERATION_UNSUPPORTED/);
});

const OPERATION = '11111111-1111-4111-8111-111111111111';
const running = { id: OPERATION, state: 'BUILDING', platform: 'android', device: { id: 'emulator-5554', name: 'Pixel' }, source: { kind: 'branch', ref: 'develop' }, log: [{ message: 'Compilando' }], updatedAt: '2026-12-07T10:00:00.000Z' };

test('app_install devolve o id na hora, sem esperar a instalação, e app_install_status consulta e cancela', async () => {
  const branch = await call('app_install', { project: 'app', environment: 'dsv', platform: 'android', ref: 'develop' }, { 'install.run': { operationId: OPERATION, operation: running } });
  assert.equal(branch.seen[0].channel, 'install.run');
  assert.deepEqual(JSON.parse(branch.text), { id: OPERATION, state: 'BUILDING', device: 'Pixel', platform: 'android', source: { kind: 'branch', ref: 'develop' }, log: ['Compilando'], at: '2026-12-07T10:00:00.000Z' });
  const file = await call('app_install', { file: '/x/app.apk', device: 'emulator-5554' }, { 'install.run': { operationId: OPERATION, operation: running } });
  assert.deepEqual(file.seen[0].payload, { path: '/x/app.apk', device: 'emulator-5554' });
  const failed = { ...running, state: 'FAILED', error: 'INSTALL_NO_DEVICE' };
  const listed = await call('app_install_status', {}, { 'install.list': { operations: [failed, { ...running, id: 'x', state: 'DONE', warning: 'INSTALL_NOT_OPENED', cleanupFailed: true }] } });
  assert.deepEqual(listed.seen[0], { channel: 'install.list', payload: {} });
  const [one, two] = JSON.parse(listed.text);
  assert.match(one.message, /Nenhum aparelho disponível/);
  assert.equal(two.warning, 'INSTALL_NOT_OPENED');
  assert.equal(two.cleanupFailed, true);
  assert.match(two.message, /não abriu.*limpar os arquivos temporários/);
  assert.equal((await call('app_install_status', { operation: OPERATION }, { 'install.list': { operations: [running] } })).seen[0].payload.operationId, OPERATION);
  const cancelled = await call('app_install_status', { operation: OPERATION, cancel: true }, { 'install.cancel': { operation: { ...running, state: 'CANCELLED' } } });
  assert.deepEqual(cancelled.seen[0], { channel: 'install.cancel', payload: { operationId: OPERATION } });
  assert.equal(JSON.parse(cancelled.text).state, 'CANCELLED');
  assert.equal((await call('app_install_status', { cancel: true }, {})).error, undefined);
});

test('paridade: o que a tela faz com instalações o agente alcança pelas ferramentas, e a janela e o agente usam os mesmos canais', async () => {
  const { channels } = await import('../../../../electron/ipc/channels/ipc-channels.mjs');
  const { validators, agentValidators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  for (const channel of ['install.run', 'install.list', 'install.cancel']) {
    assert.ok(agentChannels.has(channel), `${channel} no agente`);
    assert.ok(channels.includes(channel), `${channel} na janela`);
    assert.ok(validators[channel] || agentValidators[channel], `${channel} com esquema`);
  }
  assert.ok(!channels.includes('install.history') && !agentChannels.has('install.history'));
  const used = new Set(tools.filter(tool => ['app_install', 'app_install_status'].includes(tool.name)).map(tool => tool.name));
  assert.equal(used.size, 2);
});

test('instalar devolve o id na hora: não espera mais que as chamadas comuns', async () => {
  assert.equal(callTimeout('install.run'), 5 * 60 * 1000);
  assert.equal(callTimeout('session.list'), 5 * 60 * 1000);
  assert.equal(callTimeout('doctor.run'), 5 * 60 * 1000);
});

test('Live Reload: a janela e o agente leem o mesmo estado da sessão, com o motivo em frase de produto', async () => {
  const states = [{ state: 'ACTIVE' }, { state: 'CONFIGURED' }, { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' }, { state: 'FAILED', code: 'DEVICE_ROUTE_EXPIRED', action: 'restart' }];
  for (const liveReload of states) {
    const listed = JSON.parse((await call('sessions_list', {}, { 'session.list': [{ id: SESSION, state: 'RUNNING', liveReload }] })).text)[0];
    assert.equal(listed.liveReload.state, liveReload.state);
    assert.equal(listed.liveReload.reason, liveReload.code);
    assert.equal(listed.liveReload.action, liveReload.action);
    assert.equal(Boolean(listed.liveReload.message), Boolean(liveReload.code), 'o motivo vem como frase');
    const summary = (await call('session_summary', { session: SESSION }, { 'session.list': [{ id: SESSION, state: 'RUNNING', liveReload }], 'logs.summary': { total: 0, byChannel: {}, bySeverity: {}, navigations: { count: 0, last: null }, consoleErrors: [], failedRequests: [], lastId: null } })).text;
    assert.match(summary, new RegExp(`Live Reload: ${liveReload.state}`));
  }
  assert.equal(JSON.parse((await call('sessions_list', { all: true }, { 'session.list': [{ id: SESSION, state: 'STOPPED' }] })).text)[0].liveReload, undefined, 'sessão que terminou não diz nada');
});

test('o app parado no aparelho: a janela e o agente leem o mesmo aviso, e o agente sabe qual op chama', async () => {
  const read = async appStatus => JSON.parse((await call('sessions_list', {}, { 'session.list': [{ id: SESSION, state: 'RUNNING', appStatus }] })).text)[0].app;
  assert.equal(await read('OPEN'), undefined);
  const stopped = await read('PAGE_STOPPED');
  assert.deepEqual([stopped.status, stopped.action, stopped.message], ['PAGE_STOPPED', 'device_app relaunch', errorMessages.APP_PAGE_STOPPED]);
  assert.equal((await read('CLOSED')).action, 'device_app launch');
  assert.equal((await read('DEVICE_LOST')).action, undefined);
  assert.equal(JSON.parse((await call('sessions_list', { all: true }, { 'session.list': [{ id: SESSION, state: 'STOPPED', appStatus: 'PAGE_STOPPED' }] })).text)[0].app, undefined);
});

test('device_capabilities diz o estado do controle com o motivo e deixa tentar de novo pelo mesmo canal da janela', async () => {
  const blocked = { platform: 'ios', state: 'notfound', code: 'DEVICE_UNREACHABLE', reason: 'não está na lista', action: 'recheck', ops: {} };
  const answered = await call('device_capabilities', { session: SESSION, retry: true }, { 'device.capabilities': blocked });
  assert.deepEqual(answered.seen[0], { channel: 'device.capabilities', payload: { sessionId: SESSION, window: true, retry: true } });
  assert.match(answered.text, /estado notfound/);
  assert.match(answered.text, /Controle: .*Motivo: não está na lista\./);
  assert.match(answered.text, /device_capabilities com retry/);
  assert.equal((await call('device_capabilities', { session: SESSION }, { 'device.capabilities': { ...blocked, state: 'ready', code: undefined, action: undefined } })).seen[0].payload.retry, undefined);
  const { validators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  const agent = (await import('../../../../electron/ipc/validation/ipc-schemas.mjs')).agentValidators['device.capabilities'] ?? validators['device.capabilities'];
  assert.equal(agent({ sessionId: SESSION, retry: true }), true);
  assert.equal(agent({ sessionId: SESSION, retry: 'sim' }), false);
});

test('device_view pede só a captura ao core e o agente nunca abre transmissão', async () => {
  const { validators, agentValidators } = await import('../../../../electron/ipc/validation/ipc-schemas.mjs');
  assert.ok(agentChannels.has('device.view'));
  const seen = [];
  const tool = tools.find(item => item.name === 'device_view');
  const answer = await tool.run({ platform: 'android', device: 'emulator-5554' }, async (channel, payload) => { seen.push([channel, payload]); return { dataUrl: 'data:image/png;base64,AAAA' }; });
  assert.deepEqual(seen, [['device.view', { platform: 'android', device: 'emulator-5554', action: 'screenshot' }]]);
  assert.deepEqual(answer.content[0], { type: 'image', data: 'AAAA', mimeType: 'image/png' });
  assert.equal(agentValidators['device.view']({ platform: 'ios', device: 'A1B2', action: 'screenshot' }), true);
  assert.equal(agentValidators['device.view']({ platform: 'ios', device: 'A1B2', action: 'start' }), false);
  assert.equal(validators['device.view']({ platform: 'android', device: 'emulator-5554', action: 'screenshot' }), true);
  assert.equal(validators['device.view']({ platform: 'android', device: 'emulator-5554', action: 'start' }), false);
  assert.equal(validators['device.view']({ platform: 'web', device: 'x', action: 'start' }), false);
});

test('sessão que some no meio da resposta não vira "sessão informada": diz o que houve e como seguir', async () => {
  const call = async channel => {
    if (channel === 'catalog.list') return [{ id: 'loja', manifest: { displayName: 'loja' } }];
    if (channel === 'session.options') return { stages: { dev: {} }, platforms: { web: {} }, variants: [] };
    if (channel === 'session.list') return [];
    throw Object.assign(new Error(), { code: 'SESSION_NOT_FOUND' });
  };
  const reply = await handleMessage(rpc('tools/call', { name: 'session_run', arguments: { project: 'loja', platform: 'web' } }), call, '');
  assert.equal(reply.result.content[0].text, 'Uma sessão deixou de existir no Runner enquanto ele respondia. Chame session_run de novo.');
});

test('runner_status diz quando acabou de abrir o Runner, e um erro sem explicação traz o detalhe e o próximo passo', async () => {
  const { createRunnerCaller } = await import('../../../../src/mcp.mjs');
  let up = false;
  const caller = createRunnerCaller({ connect: async channel => { if (!up) throw Object.assign(new Error(), { unreachable: true }); return channel === 'catalog.list' ? [] : []; }, launch: async () => { up = true; }, waitReady: async () => {} });
  const opened = await handleMessage(rpc('tools/call', { name: 'runner_status', arguments: {} }), caller, '');
  assert.match(opened.result.content[0].text, /"openedNow":true/);
  const again = await handleMessage(rpc('tools/call', { name: 'runner_status', arguments: {} }), caller, '');
  assert.doesNotMatch(again.result.content[0].text, /openedNow/);
  const odd = await handleMessage(rpc('tools/call', { name: 'sessions_list', arguments: {} }), async () => { throw Object.assign(new Error('EACCES: permission denied, open /x'), { code: 'EACCES' }); }, '');
  assert.match(odd.result.content[0].text, /^EACCES: O Runner não conseguiu concluir a operação \(EACCES: permission denied, open \/x\)\. Confira com runner_status e tente de novo/);
});

test('projects_list só oferece a plataforma que o .mobile-runner.json deixa rodar em algum ambiente', async () => {
  const catalog = [{ id: 'web-so', manifest: { displayName: 'web-so' } }];
  const cell = available => ({ available, ...(available ? {} : { reason: 'não configura' }) });
  const options = { stages: { local: {} }, platforms: { web: {}, android: {}, ios: {} }, variants: [], contract: { names: { environments: { local: 'Local' }, variants: {} }, availability: { '': { local: { web: cell(true), android: cell(false), ios: cell(false) } } } } };
  const reply = await handleMessage(rpc('tools/call', { name: 'projects_list', arguments: {} }), async channel => channel === 'catalog.list' ? catalog : options, '');
  assert.deepEqual(JSON.parse(reply.result.content[0].text)[0].platforms, ['web']);
});

test('o MCP vivo passa para a versão nova do Runner sem reiniciar e avisa que as ferramentas mudaram', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-mcp-live-')));
  try {
    for (const [name, version] of [['old', '1.0.0'], ['new', '2.0.0']]) {
      await mkdir(path.join(root, 'runtime', name, 'src'), { recursive: true });
      await writeFile(path.join(root, 'runtime', name, 'package.json'), JSON.stringify({ version }));
    }
    await writeFile(path.join(root, 'runtime', 'new', 'src', 'mcp.mjs'),
      'export const callRunner = null;\nexport async function handleMessage(message, _call, version) { return { jsonrpc: "2.0", id: message.id, result: { served: version } }; }\n');
    await mkdir(path.join(root, 'bin'));
    await writeFile(path.join(root, 'bin', 'mcp-runtime'), 'old');
    const input = new PassThrough(), output = new PassThrough();
    const lines = [];
    output.on('data', chunk => lines.push(...String(chunk).split('\n').filter(Boolean).map(line => JSON.parse(line))));
    const served = serveMcp({ input, output, call: async () => null, root, self: pathToFileURL(path.join(root, 'runtime', 'old', 'src', 'mcp.mjs')).href });
    const send = async message => { input.write(JSON.stringify(message) + '\n'); await new Promise(resolve => setTimeout(resolve, 50)); };
    await send(rpc('initialize', {}, 1));
    assert.equal(lines.at(-1).result.serverInfo.version, '1.0.0');
    await writeFile(path.join(root, 'bin', 'mcp-runtime'), 'new');
    await send(rpc('ping', {}, 2));
    assert.deepEqual(lines.slice(-2), [{ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }, { jsonrpc: '2.0', id: 2, result: { served: '2.0.0' } }]);
    await send(rpc('ping', {}, 3));
    assert.equal(lines.filter(line => line.method === 'notifications/tools/list_changed').length, 1);
    input.end();
    await served;
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('session_logs mostra a pilha como o DevTools: só a origem nas linhas comuns, inteira nos erros e com detail', async () => {
  const stack = [{ function: 'logger', url: 'http://app/main.js', line: 10, column: 5 }, { function: 'runTask', url: 'http://app/polyfills.js', line: 4068, column: 49 }];
  const logged = [{ id: '0a1b2c3d4-1', ts: '2026-01-01T10:00:00.000Z', channel: 'console', severity: 'info', message: 'Conectado', detail: { stack } },
    { id: '0a1b2c3d4-2', ts: '2026-01-01T10:00:01.000Z', channel: 'console', severity: 'error', message: 'Falhou', detail: { stack } }];
  const { text } = await call('session_logs', { session: SESSION }, { 'logs.query': logged });
  const [info, error] = text.split(/\n(?=0a1b2c3d4-2)/);
  assert.match(info, /em logger \(http:\/\/app\/main\.js:10:5\)/);
  assert.doesNotMatch(info, /runTask/);
  assert.match(error, /em logger[\s\S]*em runTask/);
  const full = await call('session_logs', { session: SESSION, detail: true }, { 'logs.query': logged });
  assert.equal(full.text.match(/runTask/g).length, 2);
});

test('sessions_list traz só as que rodam e diz quantas terminaram; links dizem se o código é local ou publicado', async () => {
  const LINKED = '33333333-3333-4333-8333-333333333333';
  const sessions = [{ id: SESSION, state: 'RUNNING', repositoryId: 'loja', links: [{ repositoryId: 'pagamentos', sessionId: LINKED }, { repositoryId: 'entregas', source: 'published', fallbackReason: 'a porta não respondeu' }] },
    { id: LINKED, state: 'RUNNING', repositoryId: 'pagamentos', commit: { branch: 'feature/pix', short: 'abc1234' } }, { id: 'velha', state: 'STOPPED' }];
  const listed = await handleMessage(rpc('tools/call', { name: 'sessions_list', arguments: {} }), async () => sessions, '');
  const [first, ...rest] = JSON.parse(listed.result.content[0].text);
  assert.equal(rest.length, 1);
  assert.match(listed.result.content[1].text, /^1 sessão terminou/);
  assert.equal(first.links[0].source, 'código local');
  assert.match(first.links[0].code, /feature\/pix/);
  assert.deepEqual(first.links[1], { project: 'entregas', source: 'publicado', reason: 'a porta não respondeu' });
  const all = await handleMessage(rpc('tools/call', { name: 'sessions_list', arguments: { all: true } }), async () => sessions, '');
  assert.equal(JSON.parse(all.result.content[0].text).length, 3);
});

test('session_summary diz de onde vem cada parte do código e quantos arquivos foram alterados', async () => {
  const session = { id: SESSION, state: 'RUNNING', repositoryId: 'loja', sourceMode: 'local', commit: { branch: 'develop', short: 'aaa1111' }, links: [{ repositoryId: 'entregas', source: 'published' }] };
  const { text } = await call('session_summary', { session: SESSION }, { 'session.list': [session], 'logs.summary': { total: 0, byChannel: {}, bySeverity: {}, consoleErrors: [], failedRequests: [], navigations: { count: 0 } }, 'git.branches': { changes: 2 }, 'session.options': { contract: { requires: ['entregas', 'cupons'] } } });
  assert.match(text, /Código: .*develop.* · 2 arquivos alterados na pasta/);
  assert.match(text, /Ligado entregas: publicado/);
  assert.match(text, /1 de 2 projetos que o app usa vêm do endereço publicado/);
});

test('code_find com follow conta o caminho até o servidor, e diz quando o código dele não está na máquina', async () => {
  const step = (kind, file, line, name) => ({ kind, project: 'loja', file, line, name });
  const path = { steps: [], calls: [{ verb: 'DELETE', address: '/pedidos/:x', server: false, steps: [step('tela', 'a.html', 3), step('código', 'a.ts', 7, 'cancelar')] }] };
  const found = { projects: [{ project: 'loja', root: '/work/loja' }], results: [{ term: 'Cancelar', more: 0, path, places: [{ project: 'loja', file: 'a.html', line: 3, text: 'Cancelar', why: 'texto da tela' }] }] };
  const { seen, text } = await call('code_find', { session: SESSION, terms: ['Cancelar'], follow: true }, { 'code.find': found });
  assert.equal(seen.find(item => item.channel === 'code.find').payload.follow, true);
  assert.match(text, /Caminho de DELETE \/pedidos\/:x:\n {4}tela loja a\.html:3\n {4}código loja a\.ts:7 cancelar\n {4}servidor: não está nesta máquina\n\nO código do servidor não está nesta máquina.*repita com server/);
});

test('device_flow com goTo e saveAs, e project_screens, falam com os canais e contam o resultado', async () => {
  const went = { ok: true, ms: 900, passos: [{ passo: 1, ok: true, resumo: 'Tocou no botão "Favoritos"', ms: 900, avisos: ['Novidades'] }], tela: 'x', caminho: { nome: 'Meus favoritos', pulados: 1 } };
  const go = await call('device_flow', { session: SESSION, goTo: 'Meus favoritos' }, { 'device.flow': went });
  assert.deepEqual(go.seen[0].payload, { sessionId: SESSION, goTo: 'Meus favoritos' });
  assert.match(go.text, /^O passo deu certo\.\nJá estava no meio do caminho "Meus favoritos": pulei o primeiro passo\.\n1\. .*Fechei o aviso conhecido "Novidades"\. \(0,9 s\)/);
  const steps = [{ action: 'tap', target: 'Favoritos' }];
  const learned = await call('device_flow', { session: SESSION, steps, saveAs: 'Conta' }, { 'device.flow': { ...went, caminho: { nome: 'Conta', salvo: false, motivo: 'Falta o fim.' } } });
  assert.deepEqual(learned.seen[0].payload, { sessionId: SESSION, steps, saveAs: 'Conta' });
  assert.match(learned.text, /Não salvei o caminho "Conta"\. Falta o fim\./);
  assert.match((await call('device_flow', { session: SESSION, goTo: 'Conta' }, { 'device.flow': { ok: true, passos: [], titulo: 'Conta', caminho: { nome: 'Conta', chegou: true } } })).text, /já está aberta/);
  const flow = controlValidators['device.flow'];
  assert.deepEqual([{ goTo: 'Conta' }, { steps, saveAs: 'Conta' }, { steps, goTo: 'Conta' }, { saveAs: 'Conta' }, {}].map(rest => flow({ sessionId: SESSION, ...rest })), [true, true, false, false, false]);
  const known = { paths: [{ name: 'Conta', steps: [{}], from: 'Início', changed: true }], notices: [{ id: 'n1', see: 'Novidades', tap: 'Agora não', on: false }] };
  const added = await call('project_screens', { project: 'mob', op: 'notice_add', see: 'Novidades', tap: 'Agora não' }, { 'screens.change': known });
  assert.deepEqual(added.seen.at(-1).payload, { repositoryId: 'mob', op: 'notice_add', see: 'Novidades', tap: 'Agora não' });
  assert.match(added.text, /desligado\. Pergunte à pessoa/);
  assert.match(added.text, /- "Conta": 1 passo, sai de "Início" \(o app mudou: aprenda de novo\)/);
  const change = controlValidators['screens.change'], id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual([{ op: 'notice_on', id }, { op: 'notice_on' }, { op: 'notice_add', see: 'ab' }, { op: 'path_remove', name: 'Conta' }].map(rest => change({ repositoryId: 'loja', ...rest })), [true, false, false, true]);
});
