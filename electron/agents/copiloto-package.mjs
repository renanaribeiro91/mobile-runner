// @ts-check
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { KEEP, SKIP } from './copiloto-install.constants.mjs';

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
 * The packaged plugin, with this Runner's version, its own Node in the hooks and the places it talks to the Runner by.
 * @param {{ source: string, folder: string, dataDir: string, version: string, node: string, claude: string }} options
 */
export async function stageCopiloto({ source, folder, dataDir, version, node, claude }) {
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
