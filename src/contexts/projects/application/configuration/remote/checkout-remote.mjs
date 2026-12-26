// Where a checkout on this machine comes from: its `origin`, asked to Git without the person's system configuration.
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { remote } from '../document/config-document.mjs';

async function git(checkout, args) {
  try {
    return (await exec(await resolveBinary('git'), ['-C', checkout, ...args], { timeout: 20000, maxBuffer: 65536,
      env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } })).stdout.trim();
  } catch { throw new RunnerError('GIT_REFERENCE_UNAVAILABLE'); }
}
export async function checkoutRemote(checkout) {
  requireCondition(typeof checkout === 'string' && path.isAbsolute(checkout), 'CONFIG_INVALID');
  const dir = await realpath(checkout);
  const top = await realpath(await git(dir, ['rev-parse', '--show-toplevel']));
  requireCondition(dir === top, 'CONFIG_INVALID');
  return remote(await git(dir, ['remote', 'get-url', 'origin']));
}
/** The origin of a registered project, or why it cannot be read now (folder moved or deleted, no origin): one such project never decides for the others. */
export async function projectRemote(repo) {
  try { return await checkoutRemote(repo.checkoutPath); }
  catch { throw new RunnerError('CONFIG_PROJECT_UNREADABLE', { projectId: repo.id }); }
}
