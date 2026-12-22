import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, symlink, link, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { copySnapshot, fingerprint, snapshotInventory } from '../../src/contexts/source/infrastructure/snapshot.mjs';
import { ownedPath } from '../../src/shared/files/owned-paths.mjs';
import { createSession, transition, readSession, cleanupSession, stopSession } from '../../src/contexts/sessions/application/session.mjs';

for (const cow of [false, true]) test(`snapshot copy cow=${cow}: independent bytes, ignored files, rebased internal links`, async t => {
  const base = await fixture(t); const source = path.join(base, 'source'); const sessionRoot = path.join(base, 'session');
  await mkdir(source); await mkdir(sessionRoot);
  await writeFile(path.join(source, 'input'), 'original'); await writeFile(path.join(source, '.ignored'), 'ignored');
  await symlink(path.join(source, 'input'), path.join(source, 'alias'));
  const before = await fingerprint(source);
  const result = await copySnapshot({ source, sessionRoot, name: 'fixture', quotaBytes: 1024, reserveBytes: 0, cow });
  assert.equal(result.copyStrategy, cow ? 'cow-required' : 'independent-copy');
  await writeFile(path.join(result.destination, 'alias'), 'changed');
  assert.equal(await readFile(path.join(source, 'input'), 'utf8'), 'original');
  assert.equal(await readFile(path.join(result.destination, '.ignored'), 'utf8'), 'ignored');
  assert.deepEqual(await fingerprint(source), before);
  await assert.rejects(copySnapshot({ source, sessionRoot, name: 'fixture', quotaBytes: 1024, reserveBytes: 0 }), { code: 'EEXIST' });
});
test('external links and quotas reject before creating snapshot outputs', async t => {
  const base = await fixture(t); const source = path.join(base, 'source'); const sessionRoot = path.join(base, 'session');
  await mkdir(source); await mkdir(sessionRoot); await writeFile(path.join(source, 'data'), 'size');
  await assert.rejects(copySnapshot({ source, sessionRoot, name: 'fixture', quotaBytes: 1 }), { code: 'DISK_BUDGET_INSUFFICIENT' });
  assert.deepEqual(await readdir(sessionRoot), []);
  await symlink(base, path.join(source, 'escape'));
  await assert.rejects(snapshotInventory(source), { code: 'SHADOW_LINK_ESCAPE' });
  assert.deepEqual(await readdir(sessionRoot), []);
});
test('owned outputs reject traversal, symlink roots/parents and hardlinks', async t => {
  const base = await fixture(t); await mkdir(path.join(base, 'outside')); await symlink(path.join(base, 'outside'), path.join(base, 'escape'));
  await assert.rejects(ownedPath(base, '../escape'), { code: 'PATH_ESCAPE' });
  await assert.rejects(ownedPath(base, 'escape/file'), { code: 'PATH_ESCAPE' });
  await writeFile(path.join(base, 'file'), 'content'); await link(path.join(base, 'file'), path.join(base, 'hardlink'));
  await assert.rejects(ownedPath(base, 'hardlink'), { code: 'PATH_ESCAPE' });
  await assert.rejects(ownedPath(path.join(base, 'escape'), 'file'), { code: 'PATH_ESCAPE' });
});
test('sessions isolate concurrent owners, CAS stale handles, active cleanup, foreign files', async t => {
  const base = await fixture(t);
  const [a, b] = await Promise.all([createSession(base), createSession(base)]);
  assert.notEqual(a.root, b.root);
  const stale = await readSession(base, a.state.id);
  await transition(a, 'STAGING');
  await assert.rejects(transition(stale, 'NOT_RUN'), { code: 'SESSION_CONFLICT' });
  await assert.rejects(cleanupSession(base, a.state.id), { code: 'SESSION_ACTIVE' });
  await assert.rejects(stopSession(base, a.state.id), { code: 'PROCESS_OWNER_NOT_ATTACHED' });
  await transition(a, 'FAILED'); await cleanupSession(base, a.state.id);
  assert.equal((await readSession(base, b.state.id)).state.state, 'CREATED');
  await stopSession(base, b.state.id); await cleanupSession(base, b.state.id);
});
