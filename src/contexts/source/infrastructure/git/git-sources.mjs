import { exec, spawn } from '../../../../shared/process/execution/child.mjs';
import { mkdir, lstat, readdir } from 'node:fs/promises';
import { freeBytesOf } from '../../../../shared/files/disk-free.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { requireCondition, RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';
import { withLoginEnv } from '../../../toolchain/infrastructure/environment/login-env.mjs';

/** Local files that are not in the version and never go into a session workspace: credentials and keys seeded from the folder or live-synced. */
export const isSecretPath = relative => /(^|\/)(\.env(\..*)?|secrets\..*|\.npmrc|[^/]*\.(pem|p12|keystore|jks))$/.test(relative);

export const gitEnv = { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}) };
// The server itself says it only takes some networks.
const NOT_ALLOWED = /IP allow list/i;
// The server was not reached from here (no internet, VPN off, no DNS, timeout).
const NETWORK_DOWN = /Could not resolve host|Temporary failure in name resolution|Failed to connect|Connection (?:refused|timed out|reset)|Network is unreachable|Operation timed out|Proxy CONNECT|SSL_ERROR_SYSCALL|Connection closed by/i;
// The server answered but refused this machine's Git credentials: a login or permission problem, not the network.
const ACCESS_DENIED = /Authentication failed|Repository not found|could not read Username|Permission denied|terminal prompts disabled|returned error: 40[13]/i;
/** Why Git could not use the remote, from its own words: 'not-allowed' (the server refuses this network), 'network' (it was not reached) or 'denied' (the login or permission); undefined when it says none. The allow list goes first: it answers 403 too. */
export const accessProblemOf = (stderr, killed = false) => NOT_ALLOWED.test(stderr) ? 'not-allowed' : NETWORK_DOWN.test(stderr) || (killed && !stderr) ? 'network' : ACCESS_DENIED.test(stderr) ? 'denied' : undefined;
/** What the person's terminal gives Git to reach a server: their proxy, SSH agent and Git configuration files. */
const REMOTE_PASSTHROUGH = ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy', 'SSH_AUTH_SOCK', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_GLOBAL', 'XDG_CONFIG_HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData'];
/**
 * The environment of every call that talks to a remote, so it behaves as `git fetch` in the person's terminal: their HOME, their system configuration (where the
 * macOS and Windows credential helpers are installed, which the local calls deliberately skip) and the PATH their helpers are found on. Prompts stay off.
 */
async function remoteGitEnv(extra = {}) {
  const { PATH } = await withLoginEnv();
  return { GIT_CONFIG_NOSYSTEM: undefined, ...(PATH ? { PATH } : {}), ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
    ...Object.fromEntries(REMOTE_PASSTHROUGH.filter(name => process.env[name]).map(name => [name, process.env[name]])), ...extra };
}
async function git(cwd, args, timeout = 20000, extraEnv = {}) {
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
const safeRef = value => typeof value === 'string' && value.length <= 180 &&
  !value.startsWith('-') && !value.startsWith('/') && !value.includes('..') && !/[~^:?*[\]\\\s]/.test(value) &&
  value.split('/').every(part => part && !part.startsWith('.')) && !value.endsWith('.lock');
const modeFor = (options, id) => options[id + '-source-mode'] ?? options['source-mode'] ?? 'local';
const refFor = (options, id) => options[id + '-ref'] ?? null;
const shaValue = value => /^[a-f0-9]{40,64}$/.test(value);
const DIVIDER = '\u001f';
export async function listGitBranches(id, root) {
  const current = await inspectGitSource(id, root);
  const local = (await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']))
    .split('\n').filter(Boolean);
  const cachedOrigin = (await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin']))
    .split('\n').filter(x => x && x !== 'origin/HEAD');
  return { id, current, local, cachedOrigin, fetchedNow: false };
}
const refFormat = ['%(refname)', '%(committerdate:iso-strict)', '%(upstream)', '%(upstream:track)', '%(subject)'].join(DIVIDER);
async function readRefs(root, ...patterns) {
  const lines = await git(root, ['for-each-ref', '--sort=-committerdate', `--format=${refFormat}`, ...patterns]);
  return lines.split('\n').filter(Boolean).map(line => {
    const [ref, committedAt, upstream, track, subject] = line.split(DIVIDER);
    return { ref, committedAt, upstream, track, subject };
  });
}
/** Branches (local plus the remote ones already known), tags and the current branch, newest first; never touches the network. */
export async function listGitRefs(root) {
  const [heads, remotes, tags, current, status] = await Promise.all([
    readRefs(root, 'refs/heads'), readRefs(root, 'refs/remotes/origin'), readRefs(root, 'refs/tags'),
    git(root, ['symbolic-ref', '--short', 'HEAD']).catch(() => ''),
    git(root, ['status', '--porcelain', '--untracked-files=normal']),
  ]);
  const byName = new Map();
  for (const head of heads) byName.set(head.ref.slice('refs/heads/'.length), { subject: head.subject, committedAt: head.committedAt, unpushed: !head.upstream || /ahead/.test(head.track) });
  for (const remote of remotes) {
    const name = remote.ref.slice('refs/remotes/origin/'.length);
    const known = byName.get(name);
    if (name === 'HEAD') continue;
    if (!known) byName.set(name, { subject: remote.subject, committedAt: remote.committedAt, unpushed: false });
    else if (Date.parse(remote.committedAt) > Date.parse(known.committedAt)) Object.assign(known, { subject: remote.subject, committedAt: remote.committedAt });
  }
  const branches = [...byName].map(([name, info]) => ({ name, ...info })).sort((a, b) => Date.parse(b.committedAt) - Date.parse(a.committedAt));
  const here = branches.find(branch => branch.name === current);
  return { current: here ? { ...here, dirty: status.length > 0 } : null, changes: status ? status.split('\n').length : 0, branches,
    tags: tags.map(tag => ({ name: tag.ref.slice('refs/tags/'.length), subject: tag.subject, committedAt: tag.committedAt })) };
}
/** One commit by (a prefix of) its SHA, for a pasted code; null when no commit has it. */
export async function findCommit(root, text) {
  if (!/^[a-f0-9]{7,64}$/i.test(text)) return null;
  try {
    const [sha, author, committedAt, subject] = (await git(root, ['log', '-1', `--format=%H${DIVIDER}%an${DIVIDER}%cI${DIVIDER}%s`, '--end-of-options', `${text}^{commit}`])).split(DIVIDER);
    return { sha, author, committedAt, subject };
  } catch { return null; }
}
async function lastCommit(root, sha) {
  const [committedAt, subject] = (await git(root, ['log', '-1', `--format=%cI${DIVIDER}%s`, sha])).split(DIVIDER);
  return { committedAt, subject };
}
const revision = (root, ref) => git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', ref + '^{commit}']).catch(() => null);
async function isAncestor(root, ancestor, descendant) {
  try { await git(root, ['merge-base', '--is-ancestor', ancestor, descendant]); return true; } catch { return false; }
}
const cacheFor = id => ownedPath(dataDir, 'git-cache/' + id);
const slot = (branch, kind) => `refs/runner/${kind}/` + createHash('sha256').update(branch).digest('hex').slice(0, 24);
function safeUrl(raw) {
  if (path.isAbsolute(raw)) return true;
  try {
    const parsed = new URL(raw);
    return ['https:', 'ssh:', 'file:'].includes(parsed.protocol) && !parsed.search && !parsed.hash && (!!parsed.hostname || parsed.protocol === 'file:');
  } catch { return /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9_.-]+:[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(raw); }
}
/** What reaches a server: logins, address rewrites, proxy and SSH settings. */
const REMOTE_SETTING = /^(?:credential\.|url\.|https?\.|protocol\.|core\.(?:sshcommand|askpass)$)/i;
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
/** The catalog code of each reason the server did not give a branch. */
export const REMOTE_PROBLEMS = { network: 'BRANCH_REMOTE_UNREACHABLE', unknown: 'BRANCH_REMOTE_UNREACHABLE', denied: 'BRANCH_REMOTE_ACCESS_DENIED', 'not-allowed': 'BRANCH_REMOTE_NOT_ALLOWED', address: 'BRANCH_REMOTE_ADDRESS_INVALID' };
/** Brings the remote branch into the Runner's own Git cache (never into the checkout); true, or the key of REMOTE_PROBLEMS that says why it could not. */
async function refreshCache(id, root, branch) {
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
/**
 * The commit a branch means: the local one when it contains the remote, the remote when it is ahead, and both
 * (`diverged`) when they split, unless `prefer` picks one. A tag or a SHA resolves as is.
 */
export async function resolveBranchSource(id, root, ref, { fetch = false, prefer } = {}) {
  requireCondition(safeRef(ref), 'GIT_REF_INVALID');
  const reachable = fetch ? await refreshCache(id, root, ref) : true;
  const local = await revision(root, 'refs/heads/' + ref);
  const cache = await cacheFor(id);
  const cached = await revision(cache, slot(ref, 'remote')).catch(() => null);
  const remote = cached ?? await revision(root, 'refs/remotes/origin/' + ref);
  const remoteRoot = cached ? cache : root;
  const base = { offline: reachable !== true, ...(reachable === true ? {} : { remoteProblem: reachable }), unpushed: false };
  if (!local && !remote) {
    // A version nowhere on this machine and no way to fetch it: say why the server could not be reached instead of a generic Git failure.
    const exact = await git(root, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']).catch(error => {
      throw reachable === true ? error : new RunnerError(REMOTE_PROBLEMS[reachable]);
    });
    requireCondition(shaValue(exact), 'GIT_REF_INVALID');
    return { ...base, sha: exact, root, resolution: 'exact', lastCommit: await lastCommit(root, exact) };
  }
  const pick = (sha, from, resolution) => ({ ...base, sha, root: from, resolution, unpushed: local === sha && sha !== remote });
  let chosen;
  if (!remote) chosen = pick(local, root, 'local');
  else if (!local) chosen = pick(remote, remoteRoot, 'remote');
  else if (local === remote) chosen = pick(local, root, 'local');
  else {
    if (remoteRoot === cache) await git(cache, ['fetch', '--no-tags', '--', root, `+refs/heads/${ref}:${slot(ref, 'local')}`]);
    const ahead = await isAncestor(remoteRoot, remote, local);
    const behind = !ahead && await isAncestor(remoteRoot, local, remote);
    if (ahead) chosen = pick(local, root, 'local');
    else if (behind) chosen = pick(remote, remoteRoot, 'remote');
    else if (prefer === 'remote') chosen = pick(remote, remoteRoot, 'remote');
    else {
      const [ahead, behind] = (await git(remoteRoot, ['rev-list', '--left-right', '--count', `${local}...${remote}`]).catch(() => '')).split(/\s+/).map(Number);
      chosen = { ...pick(local, root, prefer === 'local' ? 'local' : 'diverged'), remoteSha: remote, ...(Number.isInteger(ahead) && Number.isInteger(behind) ? { split: { ahead, behind } } : {}) };
    }
  }
  return { ...chosen, lastCommit: await lastCommit(chosen.root, chosen.sha) };
}
export async function inspectGitSource(id, root, options = {}) {
  const mode = modeFor(options, id);
  requireCondition(['local', 'ref'].includes(mode), 'SOURCE_MODE_INVALID');
  const [{ branch: currentBranch, sha: currentSha }, status] = await Promise.all([
    readHead(root),
    git(root, ['status', '--porcelain', '--untracked-files=normal']),
  ]);
  const dirty = status.length > 0;
  const requested = refFor(options, id);
  if (mode === 'local') {
    requireCondition(!requested, 'SOURCE_REF_REQUIRES_REF_MODE');
    return { id, mode, branch: currentBranch, sha: currentSha, dirty, source: 'working-tree' };
  }
  requireCondition(safeRef(requested), 'GIT_REF_INVALID');
  const resolved = await resolveBranchSource(id, root, requested, { fetch: options.fetch === true, prefer: options.prefer });
  return { id, mode, branch: requested, dirty: false, source: resolved.root === root ? 'read-only-local-git' : 'runner-git-cache', ...resolved };
}
/** The version exactly as committed: whatever the project versions, its own scripts may need. */
export async function stageGitSource({ root: gitRoot, sha, destination, quotaBytes = 20 * 1024 ** 3 }) {
  requireCondition(shaValue(sha), 'GIT_REF_INVALID');
  const tracked = await git(gitRoot, ['ls-tree', '-rlz', '--full-tree', sha], 30000);
  // Ref archives consist only of normal file entries and must fit the
  // logical quota and the physical disk BEFORE extracting any file.
  let bytes = 0;
  for (const record of tracked.split('\0')) {
    if (!record) continue;
    const info = /^(100644|100755) blob [a-f0-9]{40,64}\s+(\d+)\t/.exec(record);
    requireCondition(info, 'GIT_ARCHIVE_UNSAFE');
    bytes += Number(info[2]);
    requireCondition(Number.isSafeInteger(bytes) && bytes <= quotaBytes, 'DISK_BUDGET_INSUFFICIENT');
  }
  requireCondition(bytes + 2 * 1024 ** 3 <= await freeBytesOf(path.dirname(destination)), 'DISK_BUDGET_INSUFFICIENT');
  await mkdir(destination, { recursive: true, mode: 0o700 });
  const archive = spawn(await resolveBinary('git'), ['-C', gitRoot, 'archive', '--format=tar', sha], { shell: false, stdio: ['ignore', 'pipe', 'ignore'], env: gitEnv });
  const untar = spawn(await resolveBinary('tar'), ['-xf', '-', '-C', destination, ...(process.platform === 'win32' ? [] : ['--no-same-owner'])], { shell: false, stdio: ['pipe', 'ignore', 'ignore'], env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '' } });
  archive.stdout.pipe(untar.stdin);
  const [a, b] = await Promise.all([
    new Promise((resolve, reject) => { archive.once('error', reject); archive.once('close', resolve); }),
    new Promise((resolve, reject) => { untar.once('error', reject); untar.once('close', resolve); }),
  ]);
  requireCondition(a === 0 && b === 0, 'GIT_ARCHIVE_FAILED');
  async function guard(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const p = path.join(directory, item.name);
      const st = await lstat(p);
      requireCondition(!st.isSymbolicLink() && (!st.isFile() || st.nlink === 1), 'GIT_ARCHIVE_UNSAFE');
      if (st.isDirectory()) await guard(p);
    }
  }
  await guard(destination);
  return { destination, sha, bytes };
}
/** Paths that differ from HEAD in the working tree (edited, added, deleted, untracked and not ignored): what is in the folder but not in the commit. */
export async function dirtyPaths(root, limit = 2000) {
  const listed = await git(root, ['ls-files', '-z', '--modified', '--deleted', '--others', '--exclude-standard'], 30000);
  return [...new Set(listed.split('\0').filter(Boolean))].slice(0, limit);
}
/** Whether a folder holds work that exists nowhere else: edits not committed, a stash, or commits (on a branch or on a detached HEAD) that no remote branch has. */
export async function hasUnsavedWork(root) {
  const [dirty, stash, unpushed, detached] = await Promise.all([dirtyPaths(root, 1), git(root, ['for-each-ref', 'refs/stash']),
    git(root, ['rev-list', '--branches', '--not', '--remotes', '-n', '1']), git(root, ['rev-list', 'HEAD', '--not', '--remotes', '-n', '1'])]);
  return dirty.length > 0 || stash !== '' || unpushed !== '' || detached !== '';
}
/** Current branch ('DETACHED' when none) and commit of a checkout: two cheap reads, no status. */
export async function readHead(root) {
  const [branch, sha] = await Promise.all([git(root, ['symbolic-ref', '--short', 'HEAD']).catch(() => 'DETACHED'), git(root, ['rev-parse', 'HEAD'])]);
  return { branch, sha };
}
/** Commit of a branch, tag or SHA as the checkout knows it now (local branch first, then origin as last fetched); never touches the network. */
export async function readRef(root, ref) {
  requireCondition(safeRef(ref), 'GIT_REF_INVALID');
  for (const name of [`refs/heads/${ref}`, `refs/remotes/origin/${ref}`, ref]) {
    const sha = await revision(root, name);
    if (shaValue(sha)) return { sha, root };
  }
  throw new RunnerError('GIT_REF_INVALID');
}
export { modeFor };
