// @ts-check
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../shared/process/execution/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';

/** Only the shipped sources (electron-builder files, ui/ instead of its dist/): tool state such as .omc/ is rewritten by editors/agents and, without HOME, git does not apply the user's global excludes. */
const RUNNER_SOURCE_PATHS = ['electron', 'src', 'ui', 'package.json', 'package-lock.json'];
const hash = (/** @type {import('node:crypto').BinaryLike} */ value) => createHash('sha256').update(value).digest('hex');
const stale = () => Object.assign(new Error(), { code: 'PREFLIGHT_STALE' });

/** @type {Map<string, string>} */
const archiveHashes = new Map();
/** @type {Map<string, { key: string, digest: string }>} */
const sourceHashes = new Map();

/** @param {string} root @param {string[]} args */
async function git(root, args) {
  const result = await exec(await resolveBinary('git'), ['-C', root, ...args], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 20000,
    env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  });
  return result.stdout;
}

/** What changes whenever a source file, the commit or the index does. @param {string} root */
async function sourceKey(root) {
  const [head, files, gitPaths] = await Promise.all([
    git(root, ['rev-parse', 'HEAD']),
    git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...RUNNER_SOURCE_PATHS]),
    git(root, ['rev-parse', '--git-path', 'index', '--git-path', 'config', '--git-path', 'info/attributes']),
  ]);
  const names = [...new Set([...files.split('\0'), ...gitPaths.trim().split('\n')].filter(Boolean))].sort();
  const entries = await Promise.all(names.map(async name => {
    try {
      const info = await lstat(path.join(root, name), { bigint: true });
      return [name, info.dev, info.ino, info.mode, info.size, info.mtimeNs, info.ctimeNs].join('\0');
    } catch (/** @type {any} */ error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return `${name}\0missing`;
      throw error;
    }
  }));
  return hash([head, ...entries].join('\0'));
}

/** What the build wrote about the source it came from; undefined in a checkout. @param {string} root @param {string | undefined} archive */
async function readProvenance(root, archive) {
  let metadata;
  try {
    const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    if (archive || pkg.name === '@mobile-runner/cli') metadata = JSON.parse(await readFile(path.join(root, archive ? 'dist/provenance.json' : 'provenance.json'), 'utf8'));
  } catch (/** @type {any} */ error) {
    if (error.code !== 'ENOENT' && !(archive && !process.versions.electron && error.code === 'ENOTDIR')) throw stale();
  }
  if (metadata && (metadata.schemaVersion !== 1 || metadata.distributionType !== 'mobile-runner' || !/^[a-f0-9]{64}$/.test(metadata.runnerSourceHash ?? ''))) throw stale();
  return metadata;
}

/** The recorded source plus every file shipped with it. @param {string} root @param {string} sourceHash */
async function distributedHash(root, sourceHash) {
  const digest = createHash('sha256').update(sourceHash);
  /** @param {string} relative */
  const walk = async relative => {
    const full = path.join(root, relative), info = await lstat(full);
    if (info.isDirectory()) { for (const name of (await readdir(full)).sort()) await walk(path.posix.join(relative, name)); }
    else if (info.isFile()) digest.update(relative).update('\0').update(hash(await readFile(full)));
    else throw stale();
  };
  await walk('src');
  return digest.digest('hex');
}

/** In a packaged Electron app the source root is app.asar, not a Git checkout: original-fs reads the physical archive rather than Electron's virtual directory. @param {string} archive */
async function archiveHash(archive) {
  try {
    const fsImpl = process.versions.electron ? createRequire(import.meta.url)('original-fs') : null;
    // The installed archive does not change while the app runs: hash it once per size/mtime instead of on every plan.
    const info = fsImpl ? fsImpl.statSync(archive) : await stat(archive);
    const key = `${archive}\0${info.size}\0${info.mtimeMs}`;
    if (!archiveHashes.has(key)) {
      const digest = createHash('sha256');
      for await (const chunk of fsImpl ? fsImpl.createReadStream(archive) : createReadStream(archive)) digest.update(chunk);
      archiveHashes.set(key, digest.digest('hex'));
    }
    return /** @type {string} */ (archiveHashes.get(key));
  } catch { throw stale(); }
}

/** The commit, what changed since and the files not yet added. @param {string} root */
async function checkoutHash(root) {
  try { await lstat(path.join(root, '.git')); }
  catch (/** @type {any} */ error) { if (error.code === 'ENOENT') throw new RunnerError('RUNNER_SOURCE_UNVERIFIABLE'); throw error; }
  const key = await sourceKey(root);
  const cached = sourceHashes.get(root);
  if (cached?.key === key) return cached.digest;
  const [headText, diff, untrackedText] = await Promise.all([
    git(root, ['rev-parse', 'HEAD']),
    git(root, ['diff', '--binary', 'HEAD', '--', ...RUNNER_SOURCE_PATHS]),
    git(root, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...RUNNER_SOURCE_PATHS]),
  ]);
  const head = headText.trim();
  const untracked = untrackedText.split('\0').filter(Boolean).sort();
  const fingerprint = createHash('sha256').update(head).update('\0').update(diff);
  for (const name of untracked) {
    const file = path.join(root, name);
    if (!(await lstat(file)).isFile()) throw stale();
    fingerprint.update('\0').update(name).update('\0').update(hash(await readFile(file)));
  }
  const digest = fingerprint.digest('hex');
  if (await sourceKey(root) === key) sourceHashes.set(root, { key, digest });
  return digest;
}

/** Identifies the code of this Runner, installed or in a checkout: a plan made by other code is not reused. @param {string} root */
export async function runnerSourceHash(root) {
  const archive = root.match(/^(.*?\.asar)(?:[\\/]|$)/)?.[1];
  const metadata = await readProvenance(root, archive);
  if (metadata) return distributedHash(root, metadata.runnerSourceHash);
  return archive ? archiveHash(archive) : checkoutHash(root);
}
