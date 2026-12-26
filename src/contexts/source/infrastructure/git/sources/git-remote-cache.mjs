import { mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { git, remoteGitEnv, revision } from '../command/git-command.mjs';
import { REMOTE_SETTING } from './git-sources.constants.mjs';

export const cacheFor = id => ownedPath(dataDir, 'git-cache/' + id);
export const slot = (branch, kind) => `refs/runner/${kind}/` + createHash('sha256').update(branch).digest('hex').slice(0, 24);
function safeUrl(raw) {
  if (path.isAbsolute(raw)) return true;
  try {
    const parsed = new URL(raw);
    return ['https:', 'ssh:', 'file:'].includes(parsed.protocol) && !parsed.search && !parsed.hash && (!!parsed.hostname || parsed.protocol === 'file:');
  } catch { return /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9_.-]+:[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(raw); }
}
/**
 * The person's Git settings for the server as Git resolves them in THEIR folder. A `includeIf "gitdir:..."` (one login per folder of work) only matches there, not in the
 * Runner's own cache, so they are read from the checkout and handed to the fetch by environment (never argv, never the cache's config on disk).
 */
async function remoteSettings(root) {
  const listed = await git(root, ['config', '--list', '-z', '--show-scope'], 10000, await remoteGitEnv()).catch(() => '');
  // The system files load by themselves in the cache; what the person's own files (global, with their folder-dependent includes, and the checkout's) say needs handing over.
  const parts = listed.split('\0'), found = [];
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const at = parts[index + 1].indexOf('\n');
    if (at > 0 && ['global', 'local', 'worktree'].includes(parts[index])) found.push([parts[index + 1].slice(0, at), parts[index + 1].slice(at + 1)]);
  }
  return found.filter(([key]) => REMOTE_SETTING.test(key));
}
/** Brings the remote branch into the Runner's own Git cache (never into the checkout); true, or the key of REMOTE_PROBLEMS that says why it could not. */
export async function refreshCache(id, root, branch) {
  const remote = await git(root, ['remote', 'get-url', 'origin']).catch(() => null);
  if (!remote) return true;
  if (!safeUrl(remote)) return 'address';
  const cache = await cacheFor(id);
  await mkdir(cache, { recursive: true, mode: 0o700 });
  await git(cache, ['init', '--bare']);
  // The address (which may carry credentials) reaches Git through the environment only: never argv, never the cache's config on disk.
  const settings = [['remote.origin.url', remote], ...await remoteSettings(root)];
  const remoteEnv = await remoteGitEnv({ GIT_CONFIG_COUNT: String(settings.length), ...Object.fromEntries(settings.flatMap(([key, value], index) => [[`GIT_CONFIG_KEY_${index}`, key], [`GIT_CONFIG_VALUE_${index}`, value]])) });
  // What the checkout already has of the branch comes from disk first: the server then sends only what is new, never a whole history that outlasts the timeout on every plan.
  const known = await revision(root, 'refs/heads/' + branch) ? 'refs/heads/' + branch : await revision(root, 'refs/remotes/origin/' + branch) ? 'refs/remotes/origin/' + branch : null;
  if (known) await git(cache, ['fetch', '--no-tags', '--', root, `+${known}:${slot(branch, 'local')}`], 60000).catch(() => {});
  try { await git(cache, ['-c', 'core.hooksPath=/dev/null', 'fetch', '--no-tags', 'origin', `+refs/heads/${branch}:${slot(branch, 'remote')}`], 15000, remoteEnv); }
  catch {
    // A branch that only exists on this machine is not a lost connection: if the remote answers, the Runner just reads the local one.
    return git(cache, ['ls-remote', '--exit-code', 'origin', 'HEAD'], 15000, remoteEnv).then(() => true, error => error.details?.access ?? 'unknown');
  }
  return true;
}
