import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { watchSessionLogs } from '../../../../../../src/contexts/observation/infrastructure/logs/reading/log-watch.mjs';

const run = promisify(execFile);
const waitUntil = async (check, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (check()) return true; await new Promise(resolve => setTimeout(resolve, 25)); } return check(); };
const writeFrom = (file, text) => run(process.execPath, ['-e', `require('node:fs').appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(text)})`]);

test('o log de uma sessão escrita por outro processo (o CLI) é avisado pelo sistema de arquivos, e o de uma sessão própria não', async t => {
  const root = await fixture(t), sessions = path.join(root, 'sessions');
  const cli = '11111111-1111-4111-8111-111111111111', own = '22222222-2222-4222-8222-222222222222';
  await mkdir(path.join(sessions, cli), { recursive: true }); await mkdir(path.join(sessions, own), { recursive: true });
  const told = [];
  const stop = watchSessionLogs({ sessionsDir: sessions, onChange: id => told.push(id), owned: id => id === own });
  t.after(stop);
  await new Promise(resolve => setTimeout(resolve, 100));
  await writeFrom(path.join(sessions, own, 'events.jsonl'), '{}\n');
  await writeFrom(path.join(sessions, cli, 'state.json'), '{}');
  await writeFrom(path.join(sessions, cli, 'events.jsonl'), '{}\n');
  assert.ok(await waitUntil(() => told.includes(cli)), 'o aviso da sessão do CLI chegou');
  assert.ok(!told.includes(own), 'a sessão própria não é avisada por aqui');
});

test('uma pasta que não existe não derruba nada', () => {
  assert.equal(typeof watchSessionLogs({ sessionsDir: '/nao/existe/mesmo', onChange() {} }), 'function');
});
