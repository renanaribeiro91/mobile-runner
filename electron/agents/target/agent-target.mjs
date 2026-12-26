// @ts-check
import { randomUUID } from 'node:crypto';
import { access, constants, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { rename } from '../../../src/shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GUI_PATH_DIRS } from '../../../src/contexts/toolchain/infrastructure/environment/tools/tool-search.mjs';
import { managedBinDirs } from '../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs';
import { RunnerError } from '../../../src/shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { resolveEngineEntry } from '../../../src/shared/process/engine/engine-entry.mjs';
import { APP_PATH_FILE } from '../../../src/shared/files/paths/paths.constants.mjs';
import { ownedPath, privateDirectory } from '../../../src/shared/files/paths/owned-paths.mjs';
import { STALE_STAGE_MS } from './agent-target.constants.mjs';

const launcherSource = entry => `const { main } = await import(${JSON.stringify(pathToFileURL(entry).href)});\nawait main(process.argv.slice(2));\n`;

async function runtimeFolderOf(dataDir, entry) {
  try {
    const relative = path.relative(await realpath(path.join(dataDir, 'runtime')), await realpath(entry));
    return relative.startsWith('..') || path.isAbsolute(relative) ? null : relative.split(path.sep)[0];
  } catch { return null; }
}

/** Keeps the runtime this launcher serves and the one it served before (a running MCP may still load from it); removes the rest. */
async function keepRuntimes(dataDir, current) {
  const marker = await ownedPath(dataDir, 'bin/mcp-runtime');
  const previous = (await readFile(marker, 'utf8').catch(() => '')).trim();
  if (previous === current) return;
  await writeFile(marker, current, { mode: 0o600 });
  await pruneRuntimes(dataDir, new Set([current, previous].filter(Boolean)));
}

async function pruneRuntimes(dataDir, keep) {
  const runtime = path.join(dataDir, 'runtime');
  for (const name of await readdir(runtime).catch(() => [])) {
    if (keep.has(name)) continue;
    try {
      const folder = await ownedPath(dataDir, `runtime/${name}`, { existing: true });
      if (name.startsWith('.stage-') && Date.now() - (await stat(folder)).mtimeMs < STALE_STAGE_MS) continue;
      await rm(folder, { recursive: true, force: true });
    } catch { /* a folder in use or unreadable stays for the next update */ }
  }
}

/** The newest Node the Runner itself downloaded: a computer with no Node of its own still has one for the agent. */
export async function managedNode(dataDir, platform = process.platform) {
  const versions = (await readdir(path.join(dataDir, 'runtimes')).catch(() => [])).filter(name => /^v\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const version of versions) {
    const file = platform === 'win32' ? path.join(dataDir, 'runtimes', version, 'node.exe') : path.join(dataDir, 'runtimes', version, 'bin/node');
    if (await access(file, platform === 'win32' ? constants.F_OK : constants.X_OK).then(() => true, () => false)) return file;
  }
  return null;
}

/**
 * The command an agent runs for the Runner's MCP server: a real Node binary and a launcher at a path that never
 * changes; the launcher forwards to the current CLI entry, so the registration survives every update.
 * `appPath` is this app's own program, kept where the agent finds it to open a closed Runner (Windows and Linux have no fixed place for it).
 */
export async function resolveAgentTarget({ dataDir, appPath, resolveNode = resolveBinary, resolveEntry = resolveEngineEntry }) {
  const command = await resolveNode('node', { extraDirs: [...GUI_PATH_DIRS, ...managedBinDirs] }).catch(async () => {
    const managed = await managedNode(dataDir);
    if (!managed) throw new RunnerError('AGENT_NODE_MISSING');
    return managed;
  });
  const entry = await resolveEntry(new URL('../../../src/cli.mjs', import.meta.url), { root: dataDir });
  await privateDirectory(dataDir, 'bin');
  const launcher = await ownedPath(dataDir, 'bin/mcp.mjs');
  const source = launcherSource(entry);
  if (await readFile(launcher, 'utf8').catch(() => null) !== source) {
    const temporary = await ownedPath(dataDir, `bin/.mcp-${randomUUID()}.tmp`);
    try { await writeFile(temporary, source, { flag: 'wx', mode: 0o600 }); await rename(temporary, launcher); }
    finally { await rm(temporary, { force: true }); }
  }
  if (appPath) await writeFile(await ownedPath(dataDir, APP_PATH_FILE), appPath, { mode: 0o600 }).catch(() => {});
  const current = await runtimeFolderOf(dataDir, entry);
  if (current) await keepRuntimes(dataDir, current).catch(() => {});
  return { command, args: [launcher, 'mcp'], env: { MR_DATA_DIR: dataDir } };
}
