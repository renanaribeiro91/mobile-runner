import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { sweepToolchainLeftovers, takeToolchainLock, withFileLock } from '../../../../../src/shared/files/locks/toolchain-locks.mjs';

test('a trava leva o pid; trava de processo vivo recusa, a de processo morto é assumida', async t => {
  const file = path.join(await fixture(t), 'jdk-21.lock');
  const handle = await takeToolchainLock(file);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).pid, process.pid);
  await assert.rejects(takeToolchainLock(file), { code: 'RUNNER_BUSY' });
  await handle.close();
  const again = await takeToolchainLock(file, { identity: async () => null });
  assert.equal(JSON.parse(await readFile(file, 'utf8')).pid, process.pid);
  await again.close();
});

test('trava sem pid legível vale por um tempo e depois é tida como abandonada', async t => {
  const file = path.join(await fixture(t), 'android-sdk.lock');
  await writeFile(file, '');
  await assert.rejects(takeToolchainLock(file), { code: 'RUNNER_BUSY' });
  await utimes(file, 1e9, 1e9);
  await (await takeToolchainLock(file)).close();
});

test('a limpeza tira travas abandonadas e sobras de download e extração antigas, e deixa o que é recente ou vivo', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'dead.lock'), '999999');
  await writeFile(path.join(root, 'live.lock'), JSON.stringify({ pid: process.pid, startedAt: 'T1' }));
  await writeFile(path.join(root, 'download-a.part'), 'x');
  await mkdir(path.join(root, 'extract-old'));
  await mkdir(path.join(root, 'extract-new'));
  await writeFile(path.join(root, 'jdk-21'), 'x');
  await utimes(path.join(root, 'download-a.part'), 1e9, 1e9);
  await utimes(path.join(root, 'extract-old'), 1e9, 1e9);
  const removed = await sweepToolchainLeftovers(root, { identity: async pid => pid === process.pid ? 'T1' : null });
  assert.deepEqual(removed.sort(), ['dead.lock', 'download-a.part', 'extract-old']);
  assert.deepEqual((await readdir(root)).sort(), ['extract-new', 'jdk-21', 'live.lock']);
});

test('a limpeza automática varre as sobras das instalações de ferramentas', async t => {
  const { autoClean } = await import('../../../../../src/contexts/housekeeping/application/cache/auto-clean.mjs');
  const root = await fixture(t);
  await mkdir(path.join(root, 'toolchains'));
  await writeFile(path.join(root, 'toolchains', 'jdk-21.lock'), '999999');
  await autoClean({ root, onFailure: () => {} });
  assert.deepEqual(await readdir(path.join(root, 'toolchains')), []);
});

test('pid reaproveitado por outro programa não segura a trava: vale o horário em que o processo começou', async t => {
  const file = path.join(await fixture(t), 'jdk-17.lock');
  await writeFile(file, JSON.stringify({ pid: 4321, startedAt: 'Mon Dec 1 10:00:00 2026' }));
  await assert.rejects(takeToolchainLock(file, { identity: async () => 'Mon Dec 1 10:00:00 2026' }), { code: 'RUNNER_BUSY' });
  await (await takeToolchainLock(file, { identity: async () => 'Tue Dec 9 08:00:00 2026' })).close();
});

test('trava gravada sem o horário de início (a sonda falhou) vale como de início desconhecido: presa enquanto o pid vive', async t => {
  const file = path.join(await fixture(t), 'android-sdk.lock');
  await writeFile(file, JSON.stringify({ pid: 4321, startedAt: null }));
  await assert.rejects(takeToolchainLock(file, { identity: async () => 'qualquer horário' }), { code: 'RUNNER_BUSY' });
  await (await takeToolchainLock(file, { identity: async () => null })).close();
});

test('trava sem horário de início não prende para sempre um pid reaproveitado: passado o prazo de uma instalação, é abandonada', async t => {
  const file = path.join(await fixture(t), 'android-sdk.lock');
  await writeFile(file, JSON.stringify({ pid: 4321, startedAt: null }));
  await utimes(file, 1e9, 1e9);
  await (await takeToolchainLock(file, { identity: async () => 'um programa que reaproveitou o pid' })).close();
});

test('devolver a trava que a varredura já tirou não falha a instalação concluída', async t => {
  const { releaseToolchainLock } = await import('../../../../../src/shared/files/locks/toolchain-locks.mjs');
  const file = path.join(await fixture(t), 'jdk-21.lock');
  const handle = await takeToolchainLock(file);
  await (await import('node:fs/promises')).rm(file);
  await releaseToolchainLock(handle, file);
});

test('withFileLock: chamadas do mesmo processo esperam a vez, trava de processo morto é assumida e a de outro processo vivo recusa', async t => {
  const file = path.join(await fixture(t), 'settings.lock');
  const order = [];
  const step = (name, wait) => withFileLock(file, async () => { order.push(`${name}:in`); await new Promise(resolve => setTimeout(resolve, wait)); order.push(`${name}:out`); });
  await Promise.all([step('a', 30), step('b', 1)]);
  assert.deepEqual(order, ['a:in', 'a:out', 'b:in', 'b:out']);
  await assert.rejects(readFile(file), { code: 'ENOENT' }, 'a trava some ao terminar');
  await writeFile(file, JSON.stringify({ pid: 2 ** 22 + 1, startedAt: 'x' }));
  assert.equal(await withFileLock(file, async () => 'ok'), 'ok');
  const { processIdentity } = await import('../../../../../src/shared/files/locks/process-identity.mjs');
  await writeFile(file, JSON.stringify({ pid: process.ppid, startedAt: await processIdentity(process.ppid) }));
  await assert.rejects(withFileLock(file, async () => 'never'), { code: 'RUNNER_BUSY' });
});

test('trava que não pôde ser escrita não fica para trás segurando a próxima instalação', async t => {
  const file = path.join(await fixture(t), 'node.lock');
  await assert.rejects(takeToolchainLock(file, { identity: () => { throw new Error('disco'); } }), /disco/);
  await (await takeToolchainLock(file)).close();
});

test('a trava só aparece já escrita: um Runner fechado antes de dizer quem é não deixa uma trava vazia que bloqueia os próximos', async t => {
  const root = await fixture(t), file = path.join(root, 'deps.lock');
  const seen = [];
  const handle = await takeToolchainLock(file, { identity: async () => { seen.push(await readFile(file, 'utf8').catch(() => 'não existe')); return 'T1'; } });
  assert.deepEqual(seen, ['não existe']);
  assert.deepEqual(await readdir(root), ['deps.lock']);
  await assert.rejects(takeToolchainLock(file, { identity: async () => 'T1' }), { code: 'RUNNER_BUSY' });
  assert.deepEqual(await readdir(root), ['deps.lock']);
  await handle.close();
});
