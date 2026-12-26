import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fixture } from '../../../../support/core/helpers.mjs';
import { parseArguments } from '../../../../../src/entrypoints/cli/arguments/arguments.mjs';
import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';

async function v5Session(t) {
  const root = await fixture(t), id = randomUUID(), session = path.join(root, 'sessions', id);
  await mkdir(session, { recursive: true });
  await writeFile(path.join(session, 'state.json'), JSON.stringify({ schemaVersion: 2, owner: 'mobile-runner', id, state: 'STOPPED' }));
  return { root, id, session };
}

function followCli(t, root, id, flags = []) {
  const child = spawn(process.execPath, ['src/cli.mjs', 'logs', '--session', id, '--follow', '--json', ...flags], {
    env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const lines = () => stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const waitFor = async predicate => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      if (predicate(lines())) return;
      if (child.exitCode !== null || child.signalCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail(`CLI follow não produziu os eventos esperados; stdout=${stdout.slice(0, 300)}, stderr=${stderr.slice(0, 300)}`);
  };
  return { child, exited, lines, waitFor, output: () => stdout + stderr };
}

test('CLI consulta logs V5 filtrados e redige conteúdo sensível', async t => {
  const root = await fixture(t), id = randomUUID(), session = path.join(root, 'sessions', id);
  await mkdir(session, { recursive: true });
  await writeFile(path.join(session, 'state.json'), JSON.stringify({ schemaVersion: 2, owner: 'mobile-runner', id, state: 'STOPPED' }));
  const ts = new Date().toISOString();
  await writeFile(path.join(session, 'events.jsonl'), [
    { sessionId: id, ts, channel: 'build', severity: 'error', message: 'token=SENTINEL' },
    { sessionId: id, ts, channel: 'runner', severity: 'info', message: 'ok' },
  ].map(JSON.stringify).join('\n') + '\n');
  const { stdout } = await promisify(execFile)(process.execPath,
    ['src/cli.mjs', 'logs', '--session', id, '--channel', 'build', '--severity', 'error', '--json'],
    { env: { ...process.env, MR_DATA_DIR: root } });
  const { events } = JSON.parse(stdout);
  assert.equal(events.length, 1);
  assert.equal(events[0].channel, 'build');
  assert.doesNotMatch(stdout, /SENTINEL/);
});

test('CLI --follow acompanha registros parciais e rotação sem duplicar, aplica filtros e encerra via SIGINT', async t => {
  const { root, id, session } = await v5Session(t), file = path.join(session, 'events.jsonl');
  const ts = new Date().toISOString();
  const event = (channel, severity, message) => ({ sessionId: id, ts, channel, severity, message });
  await writeFile(file, [event('build', 'error', 'older'), event('build', 'error', 'password=SENTINEL-INITIAL'), event('runner', 'info', 'ignore')]
    .map(JSON.stringify).join('\n') + '\n');
  const follow = followCli(t, root, id, ['--channel', 'build', '--severity', 'error', '--limit', '1']);
  await follow.waitFor(lines => lines.length === 1);
  assert.equal(follow.lines()[0].message, 'password=[redigido]');

  const partial = JSON.stringify(event('build', 'error', 'token=SENTINEL-PARTIAL')) + '\n';
  await appendFile(file, partial.slice(0, partial.length - 4));
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(follow.lines().length, 1, 'linha ainda incompleta não deve aparecer');
  await appendFile(file, partial.slice(-4));
  await follow.waitFor(lines => lines.length === 2);
  assert.equal(follow.lines()[1].message, 'token=[redigido]');

  await rename(file, path.join(session, 'events.previous.jsonl'));
  await writeFile(file, JSON.stringify(event('build', 'error', 'Bearer SENTINEL-ROTATED')) + '\n');
  await follow.waitFor(lines => lines.length === 3);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(follow.lines().map(item => item.message),
    ['password=[redigido]', 'token=[redigido]', 'Bearer [redigido]']);
  assert.doesNotMatch(follow.output(), /SENTINEL/);
  follow.child.kill('SIGINT');
  assert.deepEqual(await follow.exited, { code: 130, signal: null });
});

test('CLI --follow inicia sem arquivo, ignora registros inválidos e mantém HTTP sem mensagem bruta', async t => {
  const { root, id, session } = await v5Session(t);
  const follow = followCli(t, root, id, ['--channel', 'http', '--severity', 'info']);
  const file = path.join(session, 'events.jsonl');
  // Começa com arquivo ausente. A primeira observação pode ocorrer antes ou depois da criação.
  await writeFile(file, 'invalid-json\n' + JSON.stringify({
    sessionId: id, ts: new Date().toISOString(), channel: 'http', severity: 'info',
    message: 'SENTINEL-HTTP', code: 'HTTP_OBSERVED', unexpected: 'SENTINEL-EXTRA',
  }) + '\n' + JSON.stringify({
    sessionId: id, ts: new Date().toISOString(), channel: 'http', severity: 'info',
    message: 'SENTINEL-HTTP', code: 'HTTP_OBSERVED',
  }) + '\n');
  await follow.waitFor(lines => lines.length === 1);
  assert.equal(follow.lines()[0].message, 'HTTP HTTP_OBSERVED');
  assert.doesNotMatch(follow.output(), /SENTINEL/);
  follow.child.kill('SIGINT');
  assert.deepEqual(await follow.exited, { code: 130, signal: null });
});

for (const signal of ['SIGTERM', 'SIGHUP']) {
  test(`fechar o terminal ou pedir para encerrar (${signal}) termina como o Ctrl+C, sem morrer no meio`, { skip: process.platform === 'win32' }, async t => {
    const { root, id, session } = await v5Session(t);
    await writeFile(path.join(session, 'events.jsonl'), JSON.stringify({ sessionId: id, ts: new Date().toISOString(), channel: 'build', severity: 'error', message: 'x' }) + '\n');
    const follow = followCli(t, root, id, ['--channel', 'build']);
    await follow.waitFor(lines => lines.length === 1);
    follow.child.stdout.destroy();
    follow.child.kill(signal);
    assert.deepEqual(await follow.exited, { code: 130, signal: null });
  });
}

test('--follow é aceito somente para logs; flags incompatíveis não alteram comandos existentes', () => {
  assert.equal(parseArguments(['logs', '--session', 'session-1', '--follow']).options.follow, true);
  assert.throws(() => parseArguments(['doctor', '--follow']), { code: 'ARGUMENT_INVALID' });
});

test('CLI rejeita --follow em sessão legada sem exibir logs não sanitizados', async t => {
  const root = await fixture(t), id = randomUUID(), session = path.join(root, 'sessions', id);
  await mkdir(session, { recursive: true });
  await writeFile(path.join(session, 'session.json'), JSON.stringify({ schemaVersion: 1, owner: 'mobile-runner', id, state: 'STOPPED' }));
  await mkdir(path.join(session, 'logs'));
  await writeFile(path.join(session, 'logs', 'events.jsonl'), 'SENTINEL-LEGACY\n');
  await assert.rejects(promisify(execFile)(process.execPath, ['src/cli.mjs', 'logs', '--session', id, '--follow', '--json'],
    { env: { ...process.env, MR_DATA_DIR: root } }), error => {
    assert.equal(error.code, 1);
    assert.deepEqual(JSON.parse(error.stdout), { status: 'FAILED', code: 'LOG_QUERY_INVALID', message: errorMessages.LOG_QUERY_INVALID });
    assert.doesNotMatch(error.stdout + error.stderr, /SENTINEL/);
    return true;
  });
});
