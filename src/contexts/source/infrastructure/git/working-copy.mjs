// @ts-check
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { toolFailure } from '../../../../shared/process/failures/tool-failure.mjs';
import { runIdle } from '../../../../shared/process/execution/run-idle.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { removeTree } from '../../../../shared/files/raw-fs.mjs';

/** The working copy is stuck after this long without git writing progress (never less than the old 5-minute limit). */
const COPY_IDLE_MS = 5 * 60 * 1000;
const branchName = /^[A-Za-z0-9][\w./-]{0,120}$/;

/**
 * Creates the editable clone behind Live Reload. Objects are shared with the source (git clone --local)
 * and the source is only read. The clone can never publish: its push URL is disabled.
 */
export async function createWorkingCopy({ source, target, branch, idleMs = COPY_IDLE_MS }) {
  requireCondition(branchName.test(branch) && !branch.includes('..'), 'GIT_REF_INVALID');
  const git = await resolveBinary('git');
  // No total limit: a big repository copies for as long as git keeps reporting progress; only silence for `idleMs` ends it.
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  const inClone = (...args) => runIdle(git, ['-C', target, ...args], { env, idleMs });
  await removeTree(target);
  try {
    await runIdle(git, ['clone', '--local', '--no-checkout', '--progress', source, target], { env, idleMs });
    await inClone('fetch', '--progress', '--no-tags', source, '+refs/remotes/origin/*:refs/remotes/origin/*');
    await inClone('remote', 'set-url', '--push', 'origin', 'working-copy-push-disabled');
    await inClone('checkout', '--progress', '-B', branch, `origin/${branch}`);
  } catch (error) {
    await removeTree(target);
    throw toolFailure('WORKING_COPY_FAILED', error, 'Cópia do repositório');
  }
}
