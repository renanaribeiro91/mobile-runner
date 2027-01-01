import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture, holdFolder } from '../../../../support/core/helpers.mjs';
import { listSessions, readSession } from '../../../../../src/contexts/sessions/application/store/session-store.mjs';
import { reconcileOrphanSessions } from '../../../../../src/contexts/sessions/application/store/session-recovery.mjs';
import { stopSession } from '../../../../../src/contexts/sessions/application/stop/session-stop.mjs';
import { processIdentity } from '../../../../../src/shared/files/locks/process-identity.mjs';
import { killTree } from '../../../../../src/shared/process/termination/kill-tree.mjs';

test('v2 orphan recovery preserves processes and workspace without identity proof', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'workspace'), { recursive: true });
  await writeFile(path.join(sessionRoot, 'workspace', 'keep.txt'), 'keep');
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify({
    schemaVersion: 2, owner: 'mobile-runner', id, state: 'RUNNING', port: 4201,
  }));

  await holdFolder(t, sessionRoot);
  const first = await reconcileOrphanSessions(root);
  assert.deepEqual(first, [{ id, state: 'FAILED', reason: 'PROCESS_OWNERSHIP_UNVERIFIED' }]);
  assert.equal((await readFile(path.join(sessionRoot, 'workspace', 'keep.txt'), 'utf8')), 'keep');
  const state = JSON.parse(await readFile(path.join(sessionRoot, 'state.json'), 'utf8'));
  assert.equal(state.state, 'FAILED');
  assert.equal(state.reason, 'PROCESS_OWNERSHIP_UNVERIFIED');
  // A causa vira linha de erro nos logs da sessão, para "Ver erros" mostrar o motivo.
  const events = (await readFile(path.join(sessionRoot, 'events.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.map(event => [event.channel, event.severity, event.code]), [['runner', 'error', 'PROCESS_OWNERSHIP_UNVERIFIED']]);
  assert.match(events[0].message, /não conseguiu confirmar que os processos são dele/);
  assert.deepEqual(await reconcileOrphanSessions(root), []);
});

test('v3 reconcilia uma vez, incrementa sequência e preserva PID externo e workspace', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  await mkdir(path.join(sessionRoot, 'workspace'));
  await writeFile(path.join(sessionRoot, 'workspace', 'keep.txt'), 'keep');
  const state = { schemaVersion: 3, owner: 'mobile-runner', id,
    state: 'STARTING', sequence: 1, processOwner: { pid: process.pid, startedAt: await processIdentity(process.pid) } };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(state));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(state));
  await holdFolder(t, sessionRoot);
  assert.deepEqual(await reconcileOrphanSessions(root), [{ id, state: 'FAILED', reason: 'PROCESS_OWNERSHIP_UNVERIFIED' }]);
  const recovered = JSON.parse(await readFile(path.join(sessionRoot, 'state.json'), 'utf8'));
  assert.equal(recovered.sequence, 2);
  assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'receipts', 'state-00000002.json'), 'utf8')), recovered);
  assert.equal(await readFile(path.join(sessionRoot, 'workspace', 'keep.txt'), 'utf8'), 'keep');
  assert.equal(await processIdentity(process.pid), state.processOwner.startedAt);
  assert.deepEqual(await reconcileOrphanSessions(root), []);
});

test('v3 encerra na reconciliação a árvore que o registro identifica e reconhece a que já terminou',
  { skip: process.platform === 'win32' }, async t => {
    const root = await fixture(t);
    const start = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true, stdio: 'ignore', shell: false,
    });
    const child = start();
    const guardian = start();
    t.after(async () => {
      await Promise.allSettled([killTree(child.pid), killTree(guardian.pid)]);
    });
    await Promise.all([once(child, 'spawn'), once(guardian, 'spawn')]);
    const owner = { pid: child.pid, startedAt: await processIdentity(child.pid),
      guardianPid: guardian.pid, guardianStartedAt: await processIdentity(guardian.pid) };
    const write = async () => {
      const id = randomUUID();
      const sessionRoot = path.join(root, 'sessions', id);
      await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
      const state = { schemaVersion: 3, owner: 'mobile-runner', id,
        state: 'RUNNING', sequence: 1, processOwner: owner };
      await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(state));
      await writeFile(path.join(sessionRoot, 'receipts/state-00000001.json'), JSON.stringify(state));
      return id;
    };
    const closed = Promise.all([once(child, 'close'), once(guardian, 'close')]);
    const active = await write();
    assert.deepEqual(await reconcileOrphanSessions(root),
      [{ id: active, state: 'FAILED', reason: 'PROCESS_EXITED' }]);
    await closed;

    const exited = await write();
    assert.deepEqual(await reconcileOrphanSessions(root),
      [{ id: exited, state: 'FAILED', reason: 'PROCESS_EXITED' }]);
  });

test('v3 não toca em processo que reaproveitou o número do que a sessão tinha', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', shell: false });
  t.after(() => killTree(other.pid));
  await once(other, 'spawn');
  const before = '2020-01-01T00:00:00.000Z';
  const record = { schemaVersion: 3, owner: 'mobile-runner', id, state: 'RUNNING', sequence: 1,
    processOwner: { pid: other.pid, startedAt: before, guardianPid: process.pid, guardianStartedAt: before } };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(record));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(record));
  assert.deepEqual(await reconcileOrphanSessions(root), [{ id, state: 'FAILED', reason: 'PROCESS_EXITED' }]);
  assert.equal(other.exitCode ?? other.signalCode, null);
});

test('v3 recupera receipt gravado antes do state e preserva sequência na reconciliação', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const start = { schemaVersion: 3, owner: 'mobile-runner', id, state: 'STARTING', sequence: 1 };
  const stopping = { ...start, state: 'STOPPING', sequence: 2 };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(start));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(start));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000002.json'), JSON.stringify(stopping));
  assert.deepEqual((await readSession(root, id)).state, stopping);

  await holdFolder(t, sessionRoot);
  assert.deepEqual(await reconcileOrphanSessions(root), [{ id, state: 'FAILED', reason: 'PROCESS_OWNERSHIP_UNVERIFIED' }]);
  const persisted = JSON.parse(await readFile(path.join(sessionRoot, 'state.json'), 'utf8'));
  assert.equal(persisted.sequence, 3);
  assert.equal(persisted.state, 'FAILED');
  assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'receipts', 'state-00000003.json'), 'utf8')), persisted);
  assert.deepEqual(await reconcileOrphanSessions(root), []);
});

test('v3 recupera estado terminal escrito no receipt sem reabrir sessão', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const stopping = { schemaVersion: 3, owner: 'mobile-runner', id, state: 'STOPPING', sequence: 1 };
  const stopped = { ...stopping, state: 'STOPPED', sequence: 2 };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(stopping));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(stopping));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000002.json'), JSON.stringify(stopped));
  assert.deepEqual(await reconcileOrphanSessions(root), []);
  assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'state.json'), 'utf8')), stopped);
});

test('v3 recusa receipt divergente sem modificar o state', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const state = { schemaVersion: 3, owner: 'mobile-runner', id, state: 'STARTING', sequence: 1 };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(state));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify({ ...state, id: randomUUID() }));
  await assert.rejects(reconcileOrphanSessions(root), { code: 'SESSION_JOURNAL_INVALID' });
  assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'state.json'), 'utf8')), state);
});

for (const [platform, state] of [['web', 'RUNNING'], ['android', 'RUNNING'], ['ios', 'STARTING'], ['android', 'STOP_FAILED'], ['ios', 'STOPPING']]) {
  test(`v3 ${platform} ${state} sem processos próprios (nativa, instalação interrompida) vira PROCESS_EXITED e é excluível`, async t => {
    const root = await fixture(t);
    const id = randomUUID();
    const sessionRoot = path.join(root, 'sessions', id);
    await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
    const record = { schemaVersion: 3, owner: 'mobile-runner', id, state, platform, sequence: 1, ownsProcesses: false, install: true };
    await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(record));
    await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(record));
    assert.deepEqual(await reconcileOrphanSessions(root), [{ id, state: 'FAILED', reason: 'PROCESS_EXITED' }]);
  });
}

test('v3 sessão que pode ter processo próprio mas sem registro dele continua não confirmada', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const record = { schemaVersion: 3, owner: 'mobile-runner', id, state: 'RUNNING', sequence: 1, ownsProcesses: true };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(record));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(record));
  await holdFolder(t, sessionRoot);
  assert.deepEqual(await reconcileOrphanSessions(root), [{ id, state: 'FAILED', reason: 'PROCESS_OWNERSHIP_UNVERIFIED' }]);
});

async function orphanOf(t, root, state) {
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const record = { schemaVersion: 3, owner: 'mobile-runner', id, state, sequence: 1, ownsProcesses: true };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(record));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(record));
  return { id, sessionRoot };
}

test('parar uma sessão cujo core dono não existe mais: sem nada rodando na pasta ela para; com processo na pasta, recusa sem tocar nele', async t => {
  const root = await fixture(t);
  const gone = await orphanOf(t, root, 'RUNNING');
  assert.equal((await stopSession(root, gone.id)).state, 'STOPPED');
  assert.equal((await readSession(root, gone.id)).state.sequence, 2);
  const busy = await orphanOf(t, root, 'RUNNING');
  const child = await holdFolder(t, busy.sessionRoot);
  await assert.rejects(stopSession(root, busy.id), { code: 'PROCESS_OWNER_NOT_ATTACHED' });
  assert.equal(child.exitCode, null);
  const failed = await orphanOf(t, root, 'FAILED');
  assert.equal((await stopSession(root, failed.id)).state, 'FAILED');
});

test('sessão gravada antes da troca de nome do app continua legível, com o diário e a transição intactos', async t => {
  const root = await fixture(t);
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  const state = { schemaVersion: 3, owner: 'antigo-mobile-runner', id, state: 'STOPPED', sequence: 1 };
  const next = { ...state, sequence: 2 };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(state));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000001.json'), JSON.stringify(state));
  await writeFile(path.join(sessionRoot, 'receipts', 'state-00000002.json'), JSON.stringify(next));
  assert.deepEqual((await readSession(root, id)).state, next);
  assert.deepEqual((await listSessions(root)).map(item => item.id), [id]);
  assert.equal(JSON.parse(await readFile(path.join(sessionRoot, 'state.json'), 'utf8')).owner, 'antigo-mobile-runner');
  const stranger = randomUUID();
  await mkdir(path.join(root, 'sessions', stranger));
  await writeFile(path.join(root, 'sessions', stranger, 'state.json'), JSON.stringify({ ...state, id: stranger, owner: 'outro-app' }));
  await assert.rejects(readSession(root, stranger), { code: 'SESSION_OWNERSHIP_INVALID' });
});
