// @ts-check
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../src/shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { agentDirs, runAgent } from '../connections/agent-connections.mjs';
import { jointState } from '../connections/agent-state.mjs';
import { MARKETPLACE, ID, ALREADY_GONE } from './copiloto-install.constants.mjs';
import { stageCopiloto } from './copiloto-package.mjs';
import { createWorkQueue } from '../../../src/shared/process/execution/child/work-queue.mjs';

/** The CLI's own words for a failure: its last non-empty line. @param {any} error */
export const causeOf = error => String(error?.stderr || error?.stdout || error?.message || '').split('\n').map(item => item.trim()).filter(Boolean).at(-1)?.slice(0, 300) ?? '';

/**
 * Installs, updates and removes the Runner Copiloto plugin only through the claude CLI, from a local marketplace in the Runner's own data folder.
 * Every Claude profile that uses the Runner gets it, so the one the person works in is never left out or behind.
 * @param {{ source: string, dataDir: string, version: string, target: () => Promise<{ command: string }>, resolve?: typeof resolveBinary, run?: (file: string, args: string[], timeout: number, profile?: string | null) => Promise<{ stdout: string }>, profiles?: () => Promise<(string | null)[]> }} options
 */
export function createCopilotoInstall({ source, dataDir, version, target, resolve = resolveBinary, run = runAgent, profiles = async () => [null] }) {
  const folder = path.join(dataDir, 'copiloto');
  let busy = false;
  const binary = async () => { try { return await resolve('claude', { extraDirs: agentDirs() }); } catch { return null; } };
  const cli = async (/** @type {string} */ file, /** @type {string[]} */ args, timeout = 60000, /** @type {string | null} */ profile = null) => (await run(file, args, timeout, profile)).stdout;

  /** The plugin in one profile: `installed` (this version), `outdated`, `not-installed` or `unknown`. @param {string} file @param {string | null} profile */
  async function stateIn(file, profile) {
    try {
      const list = JSON.parse(await cli(file, ['plugin', 'list', '--json'], 20000, profile));
      const entry = list.find((/** @type {any} */ item) => item.id === ID && item.scope === 'user');
      // Profiles that share one plugins folder list the plugin everywhere, enabled only where it was installed.
      if (!entry || entry.enabled === false) return { state: 'not-installed' };
      return { state: entry.version === version ? 'installed' : 'outdated', version: entry.version };
    } catch { return { state: 'unknown' }; }
  }

  async function status() {
    const file = await binary();
    if (!file) return { available: false, state: 'not-installed' };
    const each = await Promise.all((await profiles()).map(profile => stateIn(file, profile)));
    const state = jointState(each.map(item => item.state));
    if (busy && state !== 'unknown') return { available: true, state: 'updating' };
    return { available: true, state: state === 'outdated' ? 'updating' : state, ...(state === 'installed' ? { version } : {}) };
  }

  /** Each step on its own: what is already gone is not a failure. @param {string} claude @param {string[][]} steps */
  async function undo(claude, steps, /** @type {string | null} */ profile = null) {
    let failure = '';
    for (const args of steps) {
      try { await cli(claude, args, 30000, profile); } catch (error) { if (!ALREADY_GONE.test(causeOf(error))) failure ||= causeOf(error) || 'sem resposta da CLI'; }
    }
    return failure;
  }

  /** Puts this version in one profile: updated where it is, installed where it is not. @param {string} claude @param {string | null} profile @param {string} state what the profile has now */
  async function put(claude, profile, state) {
    if (state === 'installed') return false;
    if (state === 'outdated') {
      await cli(claude, ['plugin', 'marketplace', 'update', MARKETPLACE], 60000, profile);
      await cli(claude, ['plugin', 'update', ID, '--scope', 'user'], 60000, profile);
      return false;
    }
    try { await cli(claude, ['plugin', 'marketplace', 'add', folder, '--scope', 'user'], 60000, profile); } catch { await cli(claude, ['plugin', 'marketplace', 'update', MARKETPLACE], 60000, profile); }
    await cli(claude, ['plugin', 'install', ID, '--scope', 'user'], 60000, profile);
    return true;
  }

  async function install() {
    const claude = await binary();
    if (!claude) throw new RunnerError('AGENT_NOT_INSTALLED');
    busy = true;
    /** @type {(string | null)[]} */
    const fresh = [];
    /** @type {{ profile: string | null, state: string } | undefined} */
    let current;
    try {
      await stageCopiloto({ source, folder, dataDir, version, node: (await target()).command, claude });
      for (const profile of await profiles()) { current = { profile, state: (await stateIn(claude, profile)).state }; if (await put(claude, profile, current.state)) fresh.push(profile); }
    } catch (error) {
      // What this attempt installed goes away again, in the profile that failed too; a profile that already had it keeps it.
      const undone = current?.state === 'not-installed' ? [...fresh, current.profile] : fresh;
      for (const profile of new Set(undone)) await undo(claude, [['plugin', 'uninstall', ID, '--scope', 'user'], ['plugin', 'marketplace', 'remove', MARKETPLACE]], profile);
      if (!(await Promise.all((await profiles()).map(profile => stateIn(claude, profile)))).some(item => item.state !== 'not-installed')) await rm(folder, { recursive: true, force: true });
      throw new RunnerError(current?.state === 'outdated' ? 'COPILOTO_UPDATE_FAILED' : 'COPILOTO_INSTALL_FAILED', { reason: causeOf(error) });
    } finally { busy = false; }
    return status();
  }

  async function remove() {
    const claude = await binary();
    if (!claude) throw new RunnerError('AGENT_NOT_INSTALLED');
    let failure = '';
    for (const profile of await profiles()) failure ||= await undo(claude, [['plugin', 'uninstall', ID, '--scope', 'user'], ['plugin', 'marketplace', 'remove', MARKETPLACE]], profile);
    if (failure) throw new RunnerError('COPILOTO_REMOVE_FAILED', { reason: failure });
    await rm(folder, { recursive: true, force: true });
    return status();
  }

  /** Never behind: each profile that already has it moves to this version, and a profile that started using the Runner gets it too, once it was installed anywhere. */
  async function refresh() {
    const claude = await binary();
    if (!claude) return;
    const each = await Promise.all((await profiles()).map(profile => stateIn(claude, profile)));
    if (!each.some(item => item.state === 'installed' || item.state === 'outdated') || each.every(item => item.state === 'installed')) return;
    await install();
  }

  // The claude CLI edits one settings file: an update at startup and a click must not interleave.
  const { run: serial } = createWorkQueue();

  return { status, install: () => serial(install), remove: () => serial(remove), refresh: () => serial(refresh) };
}
