import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { readSession } from '../../../../../src/contexts/sessions/application/store/session-store.mjs';
import { stopSession } from '../../../../../src/contexts/sessions/application/stop/session-stop.mjs';
import { verifySession } from '../../../../../src/contexts/sessions/application/store/session-recovery.mjs';
import { removeSessions } from '../../../../../src/contexts/housekeeping/application/sessions/remove-sessions.mjs';
import { probeProcesses, processesGone } from '../../../../../src/contexts/sessions/infrastructure/session-processes.mjs';
import { processIdentity } from '../../../../../src/shared/files/locks/process-identity.mjs';
import { killTree } from '../../../../../src/shared/process/termination/kill-tree.mjs';
import { hasEnded, holdsCleaning, isUncertain } from '../../../../../src/shared/domain/sessions/states/session-states.mjs';
import { LIVE_STATES, TERMINAL_STATES } from '../../../../../src/shared/domain/sessions/states/session-states.constants.mjs';

const owner = { pid: 4000, startedAt: 'a', guardianPid: 4001, guardianStartedAt: 'b' };
const errno = code => Object.assign(new Error(code), { code });
const group = code => () => { if (code) throw errno(code); };

const probeCases = [
  ['alive child', { ids: { 4000: 'a', 4001: null } }, 'ALIVE'],
  ['alive guardian', { ids: { 4000: null, 4001: 'b' } }, 'ALIVE'],
  ['recycled child pid, nobody left', { ids: { 4000: 'other', 4001: null }, group: 'ESRCH' }, 'GONE'],
  ['recycled child pid even if its group answers', { ids: { 4000: 'other', 4001: null }, group: null }, 'GONE'],
  ['recycled guardian pid', { ids: { 4000: null, 4001: 'other' }, group: 'ESRCH' }, 'GONE'],
  ['both gone, group empty', { ids: { 4000: null, 4001: null }, group: 'ESRCH' }, 'GONE'],
  ['both gone, group still has members', { ids: { 4000: null, 4001: null }, group: null }, 'ALIVE', ['linux', 'darwin']],
  ['both gone, only a zombie leader answers EPERM', { ids: { 4000: null, 4001: null }, group: 'EPERM' }, 'GONE', ['darwin']],
  ['both gone, EPERM where it means alive', { ids: { 4000: null, 4001: null }, group: 'EPERM' }, 'UNKNOWN', ['linux']],
  ['both gone, no process groups', { ids: { 4000: null, 4001: null }, group: null }, 'GONE', ['win32']],
  ['identity cannot be read', { ids: null }, 'UNKNOWN'],
];
for (const platform of ['linux', 'darwin', 'win32']) {
  for (const [name, setup, expected, only] of probeCases) {
    if (only && !only.includes(platform)) continue;
    test(`probe ${platform}: ${name}`, async () => {
      const identity = async pid => { if (!setup.ids) throw new Error('ps'); return setup.ids[pid]; };
      assert.equal(await probeProcesses(owner, { identity, probeGroup: group(setup.group), platform }), expected);
    });
  }
}
const guardianOnly = { guardianPid: 4001, guardianStartedAt: 'b' };
for (const platform of ['linux', 'darwin', 'win32']) {
  for (const [name, seen, expected] of [['supervisor vivo', 'b', 'ALIVE'], ['supervisor encerrado', null, 'GONE'], ['pid do supervisor reciclado', 'outro', 'GONE']]) {
    test(`probe ${platform}: só o supervisor registrado, ${name}`, async () => {
      assert.equal(await probeProcesses(guardianOnly, { identity: async pid => (assert.equal(pid, 4001), seen), platform }), expected);
    });
  }
}
test('probe: dono incompleto ou com o mesmo pid nos dois papéis é desconhecido', async () => {
  for (const bad of [undefined, {}, { ...owner, guardianPid: owner.pid }, { ...owner, startedAt: '' }, { ...owner, pid: 1 }]) {
    assert.equal(await probeProcesses(bad, { identity: async () => null }), 'UNKNOWN');
  }
});
test('sessão sem processos próprios nunca precisa de sonda', async () => {
  assert.equal(await processesGone({ ownsProcesses: false }, { identity: async () => { throw new Error('sem sonda'); } }), true);
  assert.equal(await processesGone({}, { identity: async () => null }), false);
});

test('conjuntos de estados: uma fonte, STOP_FAILED é incerta e viva ao mesmo tempo', () => {
  assert.ok(LIVE_STATES.has('STOP_FAILED') && LIVE_STATES.has('STOPPING') && !LIVE_STATES.has('STOPPED'));
  assert.ok(!TERMINAL_STATES.has('STOP_FAILED'));
  const cases = [
    [{ state: 'STOPPED' }, { uncertain: false, ended: true, holds: false }],
    [{ state: 'FAILED', reason: 'MFE_PROCESS_EXITED' }, { uncertain: false, ended: true, holds: false }],
    [{ state: 'FAILED', reason: 'CLEANUP_UNVERIFIED' }, { uncertain: true, ended: false, holds: true }],
    [{ state: 'FAILED', reason: 'PROCESS_OWNERSHIP_UNVERIFIED' }, { uncertain: true, ended: false, holds: true }],
    [{ state: 'FAILED', reason: 'PROCESS_STOP_FAILED', ownsProcesses: false }, { uncertain: true, ended: false, holds: false }],
    [{ state: 'STOP_FAILED', reason: 'PROCESS_STOP_FAILED' }, { uncertain: true, ended: false, holds: true }],
    [{ state: 'RUNNING' }, { uncertain: false, ended: false, holds: true }],
  ];
  for (const [session, want] of cases) assert.deepEqual({ uncertain: isUncertain(session), ended: hasEnded(session), holds: holdsCleaning(session) }, want, JSON.stringify(session));
});

async function sleeper(t) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', shell: false });
  await once(child, 'spawn');
  const closed = once(child, 'close');
  t.after(async () => { await killTree(child.pid).catch(() => {}); await closed; });
  return { child, closed, startedAt: await processIdentity(child.pid) };
}
async function diskSession(root, extra) {
  const id = randomUUID();
  const sessionRoot = path.join(root, 'sessions', id);
  await mkdir(path.join(sessionRoot, 'receipts'), { recursive: true });
  await mkdir(path.join(sessionRoot, 'workspace'));
  const state = { schemaVersion: 3, owner: 'mobile-runner', id, state: 'FAILED', sequence: 1, ...extra };
  await writeFile(path.join(sessionRoot, 'state.json'), JSON.stringify(state));
  await writeFile(path.join(sessionRoot, 'receipts/state-00000001.json'), JSON.stringify(state));
  return { id, sessionRoot };
}
const exited = async t => {
  const first = await sleeper(t), second = await sleeper(t);
  const record = { pid: first.child.pid, startedAt: first.startedAt, guardianPid: second.child.pid, guardianStartedAt: second.startedAt };
  await Promise.all([killTree(first.child.pid), killTree(second.child.pid)]);
  await Promise.all([first.closed, second.closed]);
  return record;
};

test('verificar uma parada que falhou conclui STOPPED quando os processos já morreram', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t);
  const { id } = await diskSession(root, { state: 'STOP_FAILED', reason: 'PROCESS_STOP_FAILED', ownsProcesses: true, processOwner: await exited(t) });
  assert.deepEqual(await verifySession(root, id), { id, state: 'STOPPED', reason: undefined, uncertain: false });
  const { state } = await readSession(root, id);
  assert.equal(state.state, 'STOPPED');
  assert.equal(state.sequence, 2);
});

test('PID reciclado não deixa a sessão incerta: o início do processo diferente conta como encerrado', async t => {
  const root = await fixture(t);
  const guardian = await sleeper(t);
  const { id } = await diskSession(root, { reason: 'CLEANUP_UNVERIFIED', ownsProcesses: true,
    processOwner: { pid: process.pid, startedAt: 'outro-início', guardianPid: guardian.child.pid, guardianStartedAt: 'outro-início' } });
  const result = await verifySession(root, id);
  assert.deepEqual(result, { id, state: 'FAILED', reason: 'PROCESS_EXITED', uncertain: false });
});

test('processo realmente vivo continua incerto até tentar parar de novo, que o encerra e conclui STOPPED', async t => {
  const root = await fixture(t);
  const child = await sleeper(t), guardian = await sleeper(t);
  const { id } = await diskSession(root, { state: 'STOP_FAILED', reason: 'PROCESS_STOP_FAILED', ownsProcesses: true,
    processOwner: { pid: child.child.pid, startedAt: child.startedAt, guardianPid: guardian.child.pid, guardianStartedAt: guardian.startedAt } });
  const result = await verifySession(root, id);
  assert.equal(result.uncertain, true);
  assert.equal(result.reason, 'CLEANUP_UNVERIFIED');
  assert.equal((await stopSession(root, id)).state, 'STOPPED');
  assert.equal(await processIdentity(child.child.pid), null);
  assert.equal(await processIdentity(guardian.child.pid), null);
});

test('tentar parar de novo nunca sinaliza um pid reciclado', async t => {
  const root = await fixture(t);
  const child = await sleeper(t), guardian = await sleeper(t);
  const { id } = await diskSession(root, { state: 'STOP_FAILED', reason: 'PROCESS_STOP_FAILED', ownsProcesses: true,
    processOwner: { pid: child.child.pid, startedAt: 'outro-início', guardianPid: guardian.child.pid, guardianStartedAt: 'outro-início' } });
  assert.equal((await stopSession(root, id)).state, 'STOPPED');
  assert.equal(await processIdentity(child.child.pid), child.startedAt);
  assert.equal(await processIdentity(guardian.child.pid), guardian.startedAt);
});

test('sessão sem processos próprios (nativa, instalação interrompida) é excluível mesmo marcada incerta', async t => {
  const root = await fixture(t);
  const { id, sessionRoot } = await diskSession(root, { reason: 'PROCESS_OWNERSHIP_UNVERIFIED', install: true, ownsProcesses: false });
  assert.deepEqual(await removeSessions({ root, sessionIds: [id] }), { removed: [id], kept: [] });
  await assert.rejects(access(sessionRoot));
});

const removeCases = [
  ['viva', { state: 'RUNNING' }, 'LIVE'],
  ['parando', { state: 'STOPPING' }, 'LIVE'],
  ['pronta para iniciar', { state: 'READY' }, 'LIVE'],
  ['parada que falhou, processo vivo', { state: 'STOP_FAILED', reason: 'PROCESS_STOP_FAILED' }, 'UNCERTAIN'],
  ['limpeza não verificada, processo vivo', { reason: 'CLEANUP_UNVERIFIED' }, 'UNCERTAIN'],
  ['dono não verificado e sem registro', { reason: 'PROCESS_OWNERSHIP_UNVERIFIED' }, 'UNCERTAIN'],
];
for (const platform of ['web', 'android', 'ios']) {
  for (const [name, extra, reason] of removeCases) {
    test(`excluir ${platform}, ${name}: fica com a razão ${reason} e a pasta intacta`, async t => {
      const root = await fixture(t);
      const child = await sleeper(t), guardian = await sleeper(t);
      const { id, sessionRoot } = await diskSession(root, { platform, ownsProcesses: true,
        processOwner: { pid: child.child.pid, startedAt: child.startedAt, guardianPid: guardian.child.pid, guardianStartedAt: guardian.startedAt }, ...extra });
      assert.deepEqual(await removeSessions({ root, sessionIds: [id] }), { removed: [], kept: [{ id, reason }] });
      await access(path.join(sessionRoot, 'workspace'));
    });
  }
}
test('excluir lê de novo antes de recusar: processos que já morreram liberam a exclusão', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t);
  const { id, sessionRoot } = await diskSession(root, { reason: 'CLEANUP_UNVERIFIED', ownsProcesses: true, processOwner: await exited(t) });
  assert.deepEqual(await removeSessions({ root, sessionIds: [id] }), { removed: [id], kept: [] });
  await assert.rejects(access(sessionRoot));
});
