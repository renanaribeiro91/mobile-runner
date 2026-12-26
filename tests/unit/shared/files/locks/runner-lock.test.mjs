import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, rename, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fixture } from '../../../../support/core/helpers.mjs';
import { acquireRunnerLock } from '../../../../../src/shared/files/locks/runner-lock.mjs';
import { processIdentity } from '../../../../../src/shared/files/locks/process-identity.mjs';

test('disputa simultânea deixa apenas um dono, release é idempotente', async t => {
  const root = await fixture(t);
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => acquireRunnerLock(root)));
  const winners = results.filter(result => result.status === 'fulfilled');
  assert.equal(winners.length, 1);
  assert(results.filter(result => result.status === 'rejected').every(result => result.reason.code === 'RUNNER_BUSY'));
  const lock = path.join(root, 'runner.lock');
  const saved = JSON.parse(await readFile(lock, 'utf8'));
  assert.deepEqual({ pid: winners[0].value.pid, startedAt: winners[0].value.startedAt }, saved);
  if (process.platform !== 'win32') assert.equal((await stat(lock)).mode & 0o777, 0o600);
  await Promise.all([winners[0].value.release(), winners[0].value.release()]);
  const again = await acquireRunnerLock(root);
  await again.release();
  await assert.rejects(stat(lock), { code: 'ENOENT' });
});

test('PID vivo com início diferente é reutilização, não é dono do lock órfão', async t => {
  const root = await fixture(t);
  const lock = path.join(root, 'runner.lock');
  await writeFile(lock, JSON.stringify({ pid: process.pid, startedAt: 'início-de-outro-processo' }));
  const lease = await acquireRunnerLock(root);
  assert.equal(lease.pid, process.pid);
  assert.notEqual(lease.startedAt, 'início-de-outro-processo');
  await lease.release();
});

test('recupera também um recuperador órfão sem retirar lock de processo ativo', async t => {
  const root = await fixture(t);
  const stale = JSON.stringify({ pid: process.pid, startedAt: 'início-anterior' });
  await writeFile(path.join(root, 'runner.lock'), stale);
  await writeFile(path.join(root, 'runner.lock.recovery'), stale);
  const acquired = await acquireRunnerLock(root);
  await assert.rejects(acquireRunnerLock(root), { code: 'RUNNER_BUSY' });
  await acquired.release();
  await assert.rejects(stat(path.join(root, 'runner.lock.recovery')), { code: 'ENOENT' });
});

test('release não apaga lock substituído, mesmo com PID e início idênticos', async t => {
  const root = await fixture(t);
  const lease = await acquireRunnerLock(root);
  const lock = path.join(root, 'runner.lock');
  const original = await readFile(lock, 'utf8');
  // Kept aside, not deleted: a file system may give a deleted file's number to the next one.
  await rename(lock, `${lock}.old`);
  await writeFile(lock, original, { flag: 'wx' });
  await assert.rejects(lease.release(), { code: 'RUNNER_BUSY' });
  assert.equal(await readFile(lock, 'utf8'), original);
});

test('lock malformado e symlink não são removidos por recuperação', async t => {
  const root = await fixture(t);
  const lock = path.join(root, 'runner.lock');
  await writeFile(lock, '{');
  await assert.rejects(acquireRunnerLock(root), { code: 'RUNNER_BUSY' });
  assert.equal(await readFile(lock, 'utf8'), '{');
  await unlink(lock);
  const target = path.join(root, 'outside.txt');
  await writeFile(target, 'preserve');
  await symlink(target, lock);
  await assert.rejects(acquireRunnerLock(root), { code: 'PATH_ESCAPE' });
  assert.equal(await readFile(target, 'utf8'), 'preserve');
});

test('outro processo segura lock e SIGKILL deixa órfão recuperável', { timeout: 15000 }, async t => {
  const root = await fixture(t);
  const module = pathToFileURL(fileURLToPath(new URL('../../../../../src/shared/files/locks/runner-lock.mjs', import.meta.url))).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e',
    `const { acquireRunnerLock } = await import(process.argv[2]);
     await acquireRunnerLock(process.argv[1]);
     process.stdout.write('READY\\n');
     setInterval(() => {}, 1000);`, root, module], { stdio: ['ignore', 'pipe', 'pipe'], shell: false, env: { ...process.env, TZ: 'Pacific/Honolulu' } });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const ready = new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`child exited before ready: ${code}`)));
  });
  assert.match(String(await ready), /READY/);
  const original = await readFile(path.join(root, 'runner.lock'), 'utf8');
  await assert.rejects(acquireRunnerLock(root), { code: 'RUNNER_BUSY' });
  assert.equal(await readFile(path.join(root, 'runner.lock'), 'utf8'), original);
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  const successor = await acquireRunnerLock(root);
  assert.notEqual(successor.pid, child.pid);
  await successor.release();
});

test('quatro processos disputam órfão e apenas um adquire', { timeout: 15000 }, async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'runner.lock'), JSON.stringify({ pid: process.pid, startedAt: 'antigo' }));
  const module = new URL('../../../../../src/shared/files/locks/runner-lock.mjs', import.meta.url).href;
  const script = `const { acquireRunnerLock } = await import(process.argv[2]);
    process.stdin.once('data', async () => {
      try { await acquireRunnerLock(process.argv[1]); process.stdout.write('ACQUIRED\\n'); setInterval(() => {}, 1000); }
      catch (error) { process.stdout.write(error.code + '\\n'); }
    });`;
  const children = Array.from({ length: 4 }, () => spawn(process.execPath,
    ['--input-type=module', '-e', script, root, module],
    { stdio: ['pipe', 'pipe', 'pipe'], shell: false }));
  t.after(() => children.forEach(child => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }));
  const results = children.map(child => new Promise((resolve, reject) => {
    child.stdout.once('data', bytes => resolve(bytes.toString().trim()));
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`competitor exited without result: ${code}`)));
  }));
  for (const child of children) child.stdin.write('go\n');
  const outcomes = await Promise.all(results);
  assert.equal(outcomes.filter(value => value === 'ACQUIRED').length, 1, JSON.stringify(outcomes));
  assert(outcomes.every(value => value === 'ACQUIRED' || value === 'RUNNER_BUSY'), JSON.stringify(outcomes));
  const owner = children[outcomes.indexOf('ACQUIRED')];
  assert.equal(JSON.parse(await readFile(path.join(root, 'runner.lock'), 'utf8')).pid, owner.pid);
  const exited = once(owner, 'exit');
  owner.kill('SIGKILL');
  await exited;
  const successor = await acquireRunnerLock(root);
  await successor.release();
});

test('Windows: a PowerShell frio recebe 20 s e a falha da sonda do próprio processo não vira RUNNER_BUSY', async () => {
  const calls = [];
  const slowThenFast = async (name, args, options) => {
    calls.push({ name, timeout: options.timeout });
    if (calls.length === 1) throw Object.assign(new Error('timeout'), { killed: true });
    return { stdout: '2026-01-01T00:00:00.0000000Z\n' };
  };
  assert.equal(await processIdentity(process.pid, { platform: 'win32', execute: slowThenFast }), '2026-01-01T00:00:00.0000000Z');
  assert.deepEqual(calls.map(call => call.timeout), [20000, 20000]);
  const alwaysFails = async () => { throw new Error('probe down'); };
  await assert.rejects(processIdentity(process.pid, { platform: 'win32', execute: alwaysFails }), /probe down/);
});
