import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fixture } from '../../support/core/helpers.mjs';
import { addRepository } from '../../../src/contexts/projects/application/registration/register-project.mjs';
import { listRepositories, removeRepository } from '../../../src/contexts/projects/application/registration/catalog.mjs';
import { execFileSync } from 'node:child_process';
import { resolveBinary } from '../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('reconhece checkouts reais sem alterá-los', async t => {
  // Checkouts of real projects to register read-only, separated like PATH entries.
  const repos = (process.env.MR_E2E_PROJECT_DIRS ?? '').split(path.delimiter).filter(Boolean);
  if (!repos.length) { t.skip('MR_E2E_PROJECT_DIRS não definido'); return; }
  const root = await fixture(t);
  const git = await resolveBinary('git');
  const gitState = checkout => execFileSync(git, ['--no-optional-locks', '-C', checkout, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, maxBuffer: 8 * 1024 ** 2 });
  const before = await Promise.all(repos.map(checkout => gitState(checkout)));
  const ids = [];
  for (const checkout of repos) {
    const entry = await addRepository(checkout, root);
    assert.match(entry.id, /^local\./);
    ids.push(entry.id);
  }
  assert.equal((await listRepositories(root)).length, repos.length);
  for (const id of ids) assert((await removeRepository(id, root)).removed);
  assert.deepEqual(await Promise.all(repos.map(checkout => gitState(checkout))), before);
});
