import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, symlink, link } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { ownedPath } from '../../../../src/shared/files/paths/owned-paths.mjs';
import { createSession, transition, readSession } from '../../../../src/contexts/sessions/application/store/session-store.mjs';
import { cleanupSession, stopSession } from '../../../../src/contexts/sessions/application/stop/session-stop.mjs';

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
