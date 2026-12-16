// @ts-check
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../src/domain/errors.mjs';
import { resolveBinary } from '../src/infrastructure/process/resolve-binary.mjs';
import { agentDirs, runAgent } from './agent-connections.mjs';

export const PLUGIN = 'runner-copiloto';
export const MARKETPLACE = 'mobile-runner';
const ID = `${PLUGIN}@${MARKETPLACE}`;
const KEEP = 'work';
const SKIP = new Set(['evals', '.DS_Store']);
const ALREADY_GONE = /not (found|installed)|no marketplace|unknown (plugin|marketplace)|does not exist|não (encontrad|instalad)/i;

/** The CLI's own words for a failure: its last non-empty line. @param {any} error */
export const causeOf = error => String(error?.stderr || error?.stdout || error?.message || '').split('\n').map(item => item.trim()).filter(Boolean).at(-1)?.slice(0, 300) ?? '';

/** Plain readdir/readFile/writeFile, the calls Electron's asar layer serves: the packaged copy is read from inside app.asar. @param {string} from @param {string} to */
async function copyTree(from, to) {
  await mkdir(to, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    if (entry.isDirectory()) await copyTree(path.join(from, entry.name), path.join(to, entry.name));
    else await writeFile(path.join(to, entry.name), await readFile(path.join(from, entry.name)), { mode: 0o600 });
  }
}

const readJson = async (/** @type {string} */ file) => JSON.parse(await readFile(file, 'utf8'));
const writeJson = (/** @type {string} */ file, /** @type {unknown} */ value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });

/**
 * Installs, updates and removes the Runner Copiloto plugin only through the claude CLI, from a local marketplace in the Runner's own data folder.
 * @param {{ source: string, dataDir: string, version: string, target: () => Promise<{ command: string }>, resolve?: typeof resolveBinary, run?: (file: string, args: string[], timeout: number) => Promise<{ stdout: string }> }} options
 */
export function createCopilotoInstall({ source, dataDir, version, target, resolve = resolveBinary, run = runAgent }) {
  const folder = path.join(dataDir, 'copiloto');
  let busy = false;
  const binary = async () => { try { return await resolve('claude', { extraDirs: agentDirs() }); } catch { return null; } };
  const cli = async (/** @type {string} */ file, /** @type {string[]} */ args, timeout = 60000) => (await run(file, args, timeout)).stdout;

  /** The packaged plugin, with this Runner's version, its own Node in the hooks and the places it talks to the Runner by. @param {string} claude */
  async function stage(claude) {
    const { command: node } = await target();
    await mkdir(folder, { recursive: true, mode: 0o700 });
    for (const name of await readdir(folder)) if (name !== KEEP) await rm(path.join(folder, name), { recursive: true, force: true });
    await copyTree(source, folder);
    const hooksFile = path.join(folder, 'hooks', 'hooks.json');
    const hooks = await readJson(hooksFile);
    for (const groups of Object.values(/** @type {Record<string, any[]>} */ (hooks.hooks))) for (const group of groups) for (const hook of group.hooks) hook.command = hook.command.replace(/^"node"/, `"${node}"`);
    await writeJson(hooksFile, hooks);
    for (const name of ['plugin.json', 'marketplace.json']) {
      const file = path.join(folder, '.claude-plugin', name);
      const manifest = await readJson(file);
      for (const entry of manifest.plugins ?? [manifest]) entry.version = version;
      await writeJson(file, manifest);
    }
    await writeJson(path.join(folder, 'runner.json'), { dataDir, node, claude, version });
  }

  async function status() {
    const file = await binary();
    if (!file) return { available: false, state: 'not-installed' };
    try {
      const list = JSON.parse(await cli(file, ['plugin', 'list', '--json'], 20000));
      const entry = list.find((/** @type {any} */ item) => item.id === ID && item.scope === 'user');
      // Profiles that share one plugins folder list the plugin everywhere, enabled only where it was installed.
      if (!entry || entry.enabled === false) return { available: true, state: busy ? 'updating' : 'not-installed' };
      return { available: true, state: busy || entry.version !== version ? 'updating' : 'installed', version: entry.version };
    } catch { return { available: true, state: 'unknown' }; }
  }

  /** Each step on its own: what is already gone is not a failure. @param {string} claude @param {string[][]} steps */
  async function undo(claude, steps) {
    let failure = '';
    for (const args of steps) {
      try { await cli(claude, args, 30000); } catch (error) { if (!ALREADY_GONE.test(causeOf(error))) failure ||= causeOf(error) || 'sem resposta da CLI'; }
    }
    return failure;
  }

  async function update(/** @type {string} */ claude) {
    busy = true;
    try {
      await stage(claude);
      await cli(claude, ['plugin', 'marketplace', 'update', MARKETPLACE]);
      await cli(claude, ['plugin', 'update', ID, '--scope', 'user']);
    } catch (error) { throw new RunnerError('COPILOTO_UPDATE_FAILED', { reason: causeOf(error) }); } finally { busy = false; }
  }

  async function install() {
    const claude = await binary();
    if (!claude) throw new RunnerError('AGENT_NOT_INSTALLED');
    if (['installed', 'updating'].includes((await status()).state)) { await update(claude); return status(); }
    busy = true;
    try {
      await stage(claude);
      try { await cli(claude, ['plugin', 'marketplace', 'add', folder, '--scope', 'user']); } catch { await cli(claude, ['plugin', 'marketplace', 'update', MARKETPLACE]); }
      await cli(claude, ['plugin', 'install', ID, '--scope', 'user']);
    } catch (error) {
      await undo(claude, [['plugin', 'uninstall', ID, '--scope', 'user'], ['plugin', 'marketplace', 'remove', MARKETPLACE]]);
      await rm(folder, { recursive: true, force: true });
      throw new RunnerError('COPILOTO_INSTALL_FAILED', { reason: causeOf(error) });
    } finally { busy = false; }
    return status();
  }

  async function remove() {
    const claude = await binary();
    if (!claude) throw new RunnerError('AGENT_NOT_INSTALLED');
    const failure = await undo(claude, [['plugin', 'uninstall', ID, '--scope', 'user'], ['plugin', 'marketplace', 'remove', MARKETPLACE]]);
    if (failure) throw new RunnerError('COPILOTO_REMOVE_FAILED', { reason: failure });
    await rm(folder, { recursive: true, force: true });
    return status();
  }

  async function refresh() {
    const claude = await binary();
    if (!claude) return;
    const current = await status();
    if (current.state === 'updating') await update(claude);
  }

  // The claude CLI edits one settings file: an update at startup and a click must not interleave.
  let queue = Promise.resolve();
  /** @param {() => Promise<any>} work */
  const serial = work => { const next = queue.then(work, work); queue = next.then(() => {}, () => {}); return next; };

  return { status, install: () => serial(install), remove: () => serial(remove), refresh: () => serial(refresh) };
}
