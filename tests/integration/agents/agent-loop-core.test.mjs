import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const serverUrl = new URL('../../../src/entrypoints/core/lifecycle/server.mjs', import.meta.url).href;
const at = seconds => new Date(Date.UTC(2026, 11, 3, 10, 0, seconds)).toISOString();

/** The real core on a real data dir and its real agent socket, asked through the MCP tools. */
test('o agente lê e filtra o console e a rede de uma sessão e deixa a linha de atividade, pelo núcleo e pelo socket de verdade', async t => {
  if (process.platform === 'win32') return;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-loop-')));
  let core;
  // The core still writes in the folder until it ends.
  t.after(async () => { if (core?.kill()) await once(core, 'close'); await rm(root, { recursive: true, force: true }); });
  const previous = process.env.MR_DATA_DIR;
  process.env.MR_DATA_DIR = root;
  t.after(() => { if (previous === undefined) delete process.env.MR_DATA_DIR; else process.env.MR_DATA_DIR = previous; });
  const { callRunner, handleMessage, waitForRunner } = await import('../../../src/mcp.mjs');
  const { createSession } = await import('../../../src/contexts/sessions/application/store/session-store.mjs');
  const { createLogStore } = await import('../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs');
  const { observedLog } = await import('../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs');
  const session = await createSession(root);
  const id = session.state.id;
  await rm(path.join(session.root, 'session.json'), { force: true });
  await writeFile(path.join(session.root, 'state.json'), JSON.stringify({ ...session.state, schemaVersion: 2, state: 'STOPPED' }));
  const store = createLogStore({ sessionRoot: session.root, sessionId: id });
  const seen = [
    { ...observedLog({ kind: 'navigation', url: 'http://localhost:4200/home' }), ts: at(1) },
    { ...observedLog({ kind: 'http', method: 'GET', url: 'https://api.exemplo.com/v1/itens', status: 200, durationMs: 30, size: 4096 }), ts: at(2) },
    { ...observedLog({ kind: 'http', method: 'POST', url: 'https://api.exemplo.com/v1/login?x=1', status: 401, durationMs: 12 }), ts: at(3) },
    { ...observedLog({ kind: 'console', level: 'error', text: 'TypeError: x', args: [{ $o: 'Object', p: [['code', 7]] }] }), ts: at(4) },
    { ...observedLog({ kind: 'navigation', url: 'http://localhost:4200/home' }), ts: at(5) },
    { ...observedLog({ kind: 'http', method: 'GET', url: 'https://cdn.exemplo.com/logo.png', status: 200, durationMs: 5 }), ts: at(6) },
  ];
  for (const event of seen) await store.append(event);
  await store.close();

  const script = `import { EventEmitter } from 'node:events';
    const port = new EventEmitter();
    port.postMessage = message => process.send(message);
    process.parentPort = port;
    process.on('message', data => port.emit('message', { data }));
    await import(${JSON.stringify(serverUrl)});
    process.send({ ready: true });`;
  core = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  await once(core, 'message', { signal: AbortSignal.timeout(15000) });
  await waitForRunner(root, { deadlineMs: 15000 });

  const tool = async (name, args) => {
    const reply = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, (channel, payload) => callRunner(channel, payload, root), '');
    return { text: reply.result.content[0].text, error: reply.result.isError };
  };

  const failed = await tool('session_logs', { session: id, host: 'api', statusMin: 400 });
  assert.match(failed.text, /^\S+ \d\d:\d\d:\d\d http warn POST 401 \/v1\/login\?x=1 · 12 ms · api\.exemplo\.com\n/);
  assert.equal(failed.text.split('\n').length, 2);
  const sized = await tool('session_logs', { session: id, channel: ['http'], method: 'GET', limit: 5 });
  assert.match(sized.text, /GET 200 \/v1\/itens · 30 ms · api\.exemplo\.com · 4 KB/);
  assert.match(sized.text, /GET 200 \/logo\.png · 5 ms · cdn\.exemplo\.com/);
  const marked = await tool('session_logs', { session: id, search: 'abriu', limit: 1 });
  assert.match(marked.text, /runner info O app abriu localhost:4200\/home/);
  const objects = await tool('session_logs', { session: id, channel: ['console'], detail: true });
  assert.match(objects.text, /objeto 1: \{"code":7\}/);

  const summary = await tool('session_summary', { session: id });
  assert.match(summary.text, /Eventos no período: 6/);
  assert.match(summary.text, /Por origem: \{"runner":2,"http":3,"console":1\}/);
  assert.match(summary.text, /O app carregou página 2 vezes/);
  assert.match(summary.text, /POST 401 \/v1\/login/);
  const mark = failed.text.split('\n')[0].split(' ')[0];
  const after = await tool('session_summary', { session: id, since: mark });
  assert.match(after.text, /Eventos no período: 3/);
  assert.match(after.text, /O app carregou página 1 vez no período/);
  const before = await tool('session_summary', { session: id, until: mark });
  assert.match(before.text, /Eventos no período: 3/);

  await tool('session_stop', { session: id });
  const missed = await tool('session_capture', { session: id });
  assert.equal(missed.error, true, 'sessão que já parou não captura');
  const activity = await tool('session_logs', { session: id, channel: ['activity'] });
  assert.doesNotMatch(activity.text, /Parou a sessão|Tirou um print/, 'sessão que já parou não ganha linha nem escritor de log de volta');

  const license = await tool('prerequisite_install', { id: 'android-sdk' });
  assert.equal(license.error, true);
  assert.match(license.text, /^CONFIRMATION_REQUIRED: .* Motivo: .*confirm igual a [0-9a-f-]{36}/, 'as licenças do Android SDK esperam o sim da pessoa na janela, sem instalar nada');
  const forged = await tool('prerequisite_install', { id: 'android-sdk', confirm: '11111111-1111-4111-8111-111111111111' });
  assert.match(forged.text, /^CONFIRMATION_REQUIRED: /, 'um código que a pessoa não aprovou não vale');
  const file = await tool('app_install', { file: '/Users/pessoa/Downloads/app.apk', device: 'emulator-5554' });
  assert.equal(file.error, true);
  assert.match(file.text, /^CONFIRMATION_REQUIRED: .*confirm igual a [0-9a-f-]{36}/, 'instalar um arquivo que o agente escolheu espera o sim da pessoa, sem ler nem instalar nada');
  const wipe = await tool('device_start_over', { session: id });
  assert.equal(wipe.error, true);
  assert.match(wipe.text, /^CONFIRMATION_REQUIRED: .*confirm igual a [0-9a-f-]{36}/, 'começar do zero apaga o app e os dados dele: espera o sim da pessoa antes de qualquer coisa');
  const forgedWipe = await tool('device_start_over', { session: id, confirm: '11111111-1111-4111-8111-111111111111' });
  assert.match(forgedWipe.text, /^CONFIRMATION_REQUIRED: /, 'um código que a pessoa não aprovou não vale');
});
