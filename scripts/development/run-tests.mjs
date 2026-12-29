import { readdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveBinary } from '../../src/shared/process/execution/binary/resolve-binary.mjs';

const args = process.argv.slice(2);
const serial = args.includes('--serial');
const directories = args.filter((arg) => arg !== '--serial');
const files = [];
// Fixture repositories commit often; a user's global hooks (secret scanners) cost ~1 s per commit and test nothing here, and neither does git's own housekeeping.
const gitSettings = [['core.hooksPath', os.devNull], ['maintenance.auto', 'false'], ['gc.auto', '0']];
const fixtureGit = Object.fromEntries([['GIT_CONFIG_COUNT', String(gitSettings.length)], ...gitSettings.flatMap(([key, value], index) => [[`GIT_CONFIG_KEY_${index}`, key], [`GIT_CONFIG_VALUE_${index}`, value]])]);

/** On macOS the git found in PATH is a slow stub: the real one goes first, so the fixtures' many calls start at once. */
async function pathWithGit() {
  const current = process.env.PATH ?? '';
  const directory = path.dirname(await resolveBinary('git'));
  return current.split(path.delimiter).includes(directory) ? current : `${directory}${path.delimiter}${current}`;
}

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(name);
    else if (entry.isFile() && entry.name.endsWith('.test.mjs')) files.push(name);
  }
}

try {
  for (const directory of directories) {
    if (directory.endsWith('.test.mjs')) files.push(directory);
    else await collect(directory);
  }
  files.sort();
  if (!files.length) throw new Error('Nenhum arquivo .test.mjs encontrado');
  // Everything the tests create goes in one folder that leaves with the run. Its name is short because socket paths have a limit.
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'mrt-'));
  const dataDir = process.env.MR_DATA_DIR ?? await realpath(await mkdtemp(path.join(temporary, 'data-')));
  // Git/TypeScript fixtures spawn real processes. Bound file concurrency to avoid CPU contention
  // turning the existing preflight latency gate into a machine-load lottery.
  const concurrency = serial ? 1 : Math.min(4, os.availableParallelism());
  const child = spawn(process.execPath, ['--test', `--test-concurrency=${concurrency}`, ...files], { shell: false, stdio: 'inherit', env: { ...process.env, TMPDIR: temporary, TMP: temporary, TEMP: temporary, MR_DATA_DIR: dataDir, ...fixtureGit, PATH: await pathWithGit(), SHELL: '/bin/sh', MR_TEST_FREE_BYTES: process.env.MR_TEST_FREE_BYTES ?? String(1024 ** 4) } });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
  child.on('close', async (code, signal) => { await rm(temporary, { recursive: true, force: true, maxRetries: 5 }); process.exitCode = signal ? 1 : code ?? 1; });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
