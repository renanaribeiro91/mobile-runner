import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { withLoginEnv } from '../../../../toolchain/infrastructure/environment/login/login-env.mjs';
import { NOT_ALLOWED, NETWORK_DOWN, ACCESS_DENIED, REMOTE_PASSTHROUGH } from '../sources/git-sources.constants.mjs';
import { COMMIT_SHA } from '../../../../../shared/domain/values/state/digests.constants.mjs';

export const gitEnv = { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}) };
/** Why Git could not use the remote, from its own words: 'not-allowed' (the server refuses this network), 'network' (it was not reached) or 'denied' (the login or permission); undefined when it says none. The allow list goes first: it answers 403 too. */
export const accessProblemOf = (stderr, killed = false) => NOT_ALLOWED.test(stderr) ? 'not-allowed' : NETWORK_DOWN.test(stderr) || (killed && !stderr) ? 'network' : ACCESS_DENIED.test(stderr) ? 'denied' : undefined;
/**
 * The environment of every call that talks to a remote, so it behaves as `git fetch` in the person's terminal: their HOME, their system configuration (where the
 * macOS and Windows credential helpers are installed, which the local calls deliberately skip) and the PATH their helpers are found on. Prompts stay off.
 */
export async function remoteGitEnv(extra = {}) {
  const { PATH } = await withLoginEnv();
  return { GIT_CONFIG_NOSYSTEM: undefined, ...(PATH ? { PATH } : {}), ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
    ...Object.fromEntries(REMOTE_PASSTHROUGH.filter(name => process.env[name]).map(name => [name, process.env[name]])), ...extra };
}
export async function git(cwd, args, timeout = 20000, extraEnv = {}) {
  try {
    // Git status honors the developer's global excludes (otherwise harmless ignored files are reported as dirty), and a fetch
    // from the remote runs with the developer's own Git setup (credential helper, SSH config, certificates), exactly as in their terminal.
    // Nothing else gets HOME: prompts stay off and hooks stay disabled.
    const env = Object.fromEntries(Object.entries({ ...gitEnv, ...(['status', 'ls-files'].includes(args[0]) && process.env.HOME ? { HOME: process.env.HOME } : {}), ...extraEnv }).filter(([, value]) => value !== undefined));
    const { stdout } = await exec(await resolveBinary('git'), ['-C', cwd, ...args], { env, timeout, maxBuffer: 2 ** 20 });
    return stdout.trim();
  } catch (error) {
    if (error.code === 'BINARY_NOT_FOUND') throw error;
    const access = accessProblemOf(String(error.stderr ?? ''), error.killed);
    throw new RunnerError('GIT_REFERENCE_UNAVAILABLE', access ? { access } : undefined);
  }
}
export const safeRef = value => typeof value === 'string' && value.length <= 180 &&
  !value.startsWith('-') && !value.startsWith('/') && !value.includes('..') && !/[~^:?*[\]\\\s]/.test(value) &&
  value.split('/').every(part => part && !part.startsWith('.')) && !value.endsWith('.lock');
export const shaValue = value => COMMIT_SHA.test(value);
export const revision = (root, ref) => git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', ref + '^{commit}']).catch(() => null);
