// @ts-check
import { randomUUID } from 'node:crypto';
import { link, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../domain/errors/errors.mjs';
import { processIdentity } from './process-identity.mjs';
import { UNREADABLE_LOCK_MS, LOCK_CEILING_MS, LEFTOVER_MS } from './toolchain-locks.constants.mjs';

/**
 * Whether the process that took a lock still runs: its pid is alive and started when the lock says (a pid reused by another program does not hold it).
 * A lock with no readable pid counts as held for a while, then as abandoned. @param {string} file
 */
async function held(file, { identity = processIdentity, now = Date.now() } = {}) {
  const text = await readFile(file, 'utf8').catch(() => '');
  /** @type {{ pid?: unknown, startedAt?: unknown }} */
  let recorded = {};
  try { const parsed = JSON.parse(text); recorded = typeof parsed === 'object' && parsed ? parsed : { pid: parsed }; } catch { recorded = {}; }
  const pid = Number(recorded.pid);
  if (Number.isSafeInteger(pid) && pid > 0) {
    const started = await identity(pid).catch(() => /** @type {string | undefined} */ (undefined));
    if (started === undefined) return true;
    // A lock written when the start time could not be read (null) has an unknown start: held while its pid lives.
    if (started === null) return false;
    if (recorded.startedAt === undefined || started === recorded.startedAt) return true;
    // Written when the start time could not be read: the pid alone cannot tell the owner from a program that reused it, so it holds only as long as an install may take.
    return recorded.startedAt === null && now - ((await stat(file).catch(() => null))?.mtimeMs ?? 0) < LOCK_CEILING_MS;
  }
  const info = await stat(file).catch(() => null);
  return Boolean(info) && now - info.mtimeMs < UNREADABLE_LOCK_MS;
}

// Reading this process's start time costs a PowerShell on Windows: once per process, and a failed read is tried again next time.
/** @type {Promise<string | null> | undefined} */
let ownStart;
const ownIdentity = () => ownStart ??= processIdentity(process.pid).catch(() => { ownStart = undefined; return null; });

/** The lock appears already with its owner in it: a Runner closed halfway never leaves an empty one, which nobody could tell is abandoned. @param {string} file @param {string} text */
async function written(file, text) {
  const pending = `${file}.tmp-${randomUUID()}`, handle = await open(pending, 'wx', 0o600);
  try { await handle.writeFile(text); await link(pending, file); return handle; }
  catch (error) { await handle.close(); throw error; }
  finally { await rm(pending, { force: true }); }
}

/**
 * Takes the lock file with this process's pid in it. A lock left by a process that no longer runs is taken over, so a crash never blocks the next install.
 * @param {string} file @returns {Promise<import('node:fs/promises').FileHandle>}
 */
export async function takeToolchainLock(file, deps = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await written(file, JSON.stringify({ pid: process.pid, startedAt: await (deps.identity ? deps.identity(process.pid).catch(() => null) : ownIdentity()) }));
    } catch (error) {
      if (/** @type {any} */ (error).code !== 'EEXIST') throw error;
      if (attempt === 1 || await held(file, deps)) throw new RunnerError('RUNNER_BUSY');
      await rm(file, { force: true });
    }
  }
  throw new RunnerError('RUNNER_BUSY');
}

/** Removes what an interrupted install leaves in the toolchains folder: abandoned locks, and download and extraction folders nobody has touched for an hour. @param {string} root */
export async function sweepToolchainLeftovers(root, { now = Date.now(), ...deps } = {}) {
  const removed = [];
  for (const name of await readdir(root).catch(() => /** @type {string[]} */ ([]))) {
    const target = path.join(root, name);
    if (name.endsWith('.lock')) { if (!(await held(target, { ...deps, now }))) { await rm(target, { force: true }); removed.push(name); } continue; }
    if (!/^(download-.*\.part|extract-.*|.*\.lock\.tmp-.*)$/.test(name)) continue;
    const info = await stat(target).catch(() => null);
    if (info && now - info.mtimeMs > LEFTOVER_MS) { await rm(target, { recursive: true, force: true }); removed.push(name); }
  }
  return removed;
}

/** Gives the lock back: its file may already be gone (a sweep took it as abandoned), which never fails a finished install. @param {import('node:fs/promises').FileHandle} handle @param {string} file */
export async function releaseToolchainLock(handle, file) {
  await handle.close().catch(() => {});
  await rm(file, { force: true });
}

/** @type {Map<string, Promise<void>>} */
const turns = new Map();
/**
 * Runs `work` holding the lock file. Callers in this process wait their turn instead of finding their own lock and failing; a lock held by another running Runner
 * still answers RUNNER_BUSY, and one left by a crashed process is taken over.
 * @template T @param {string} file @param {() => Promise<T>} work @param {object} [deps] @returns {Promise<T>}
 */
export function withFileLock(file, work, deps = {}) {
  const run = (turns.get(file) ?? Promise.resolve()).then(async () => {
    const handle = await takeToolchainLock(file, deps);
    try { return await work(); } finally { await releaseToolchainLock(handle, file); }
  });
  const settled = run.then(() => {}, () => {});
  turns.set(file, settled);
  void settled.then(() => { if (turns.get(file) === settled) turns.delete(file); });
  return run;
}
