import { readdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const serial = args.includes('--serial');
const directories = args.filter((arg) => arg !== '--serial');
const files = [];
// Fixture repositories commit often; a user's global hooks (secret scanners) cost ~1 s per commit and test nothing here.
const noGitHooks = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: os.devNull };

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
  const temporaryDataDir = process.env.MR_DATA_DIR ? null : await realpath(await mkdtemp(path.join(os.tmpdir(), 'mobile-runner-tests-')));
  // Git/TypeScript fixtures spawn real processes. Bound file concurrency to avoid CPU contention
  // turning the existing preflight latency gate into a machine-load lottery.
  const concurrency = serial ? 1 : Math.min(4, os.availableParallelism());
  const child = spawn(process.execPath, ['--test', `--test-concurrency=${concurrency}`, ...files], { shell: false, stdio: 'inherit', env: { ...process.env, MR_DATA_DIR: process.env.MR_DATA_DIR ?? temporaryDataDir, ...noGitHooks, SHELL: '/bin/sh', MR_TEST_FREE_BYTES: process.env.MR_TEST_FREE_BYTES ?? String(1024 ** 4) } });
  child.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
  child.on('close', async (code, signal) => { if (temporaryDataDir) await rm(temporaryDataDir, { recursive: true, force: true }); process.exitCode = signal ? 1 : code ?? 1; });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
