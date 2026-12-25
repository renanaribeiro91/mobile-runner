// @ts-check
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../shared/process/execution/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { LEFT_OUT, LEFT_OUT_FILES, TEST_FILES } from '../../domain/code-search.constants.mjs';
import { gitEnv, isSecretPath } from './git-sources.mjs';

const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_LINE = 4000;
const TIMEOUT_MS = 15000;
const EXCLUDED = [...LEFT_OUT.map(name => `:(exclude,glob)**/${name}/**`), ...[...LEFT_OUT_FILES, ...TEST_FILES].flatMap(name => [`:(exclude,glob)**/${name}`, `:(exclude,glob)**/${name}/**`])];

/**
 * Lines of a project that match, read by Git: the folder as it is now (new files too, ignored ones never) or the commit a Branch session runs. Nothing is written and no other tool is needed.
 * @param {{ root: string, sha?: string }} place @param {string[]} expression the `-e` arguments, in order @param {{ regex?: boolean, timeout?: number }} [options]
 */
export async function grepCode({ root, sha }, expression, { regex = false, timeout = TIMEOUT_MS } = {}) {
  const args = ['-C', root, 'grep', '-n', '-I', '-i', '-z', '--no-color', '--full-name', regex ? '-E' : '-F', ...(sha ? [] : ['--untracked']), ...expression, ...(sha ? [sha] : []), '--', ':/', ...EXCLUDED];
  let output;
  try { ({ stdout: output } = await exec(await resolveBinary('git'), args, { env: { ...gitEnv, ...(process.env.HOME ? { HOME: process.env.HOME } : {}) }, timeout, maxBuffer: MAX_OUTPUT })); }
  catch (cause) {
    const error = /** @type {any} */ (cause);
    if (error.code === 1) return [];
    // A term found in too many lines: what was read already holds more than is shown.
    if (error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw error.code === 'BINARY_NOT_FOUND' ? error : new RunnerError('CODE_SEARCH_FAILED');
    output = String(error.stdout ?? '');
  }
  const hits = [];
  for (const record of output.split('\n')) {
    const [name, line, text] = record.split('\0');
    if (text === undefined || text.length > MAX_LINE) continue;
    const file = sha ? name.slice(sha.length + 1) : name;
    if (!isSecretPath(file)) hits.push({ file, line: Number(line), text });
  }
  return hits;
}

/** A file of the same version the search read; undefined when it is not there. @param {{ root: string, sha?: string }} place @param {string} file */
export async function readCode({ root, sha }, file) {
  try {
    if (!sha) return await readFile(path.join(root, file), 'utf8');
    return (await exec(await resolveBinary('git'), ['-C', root, 'show', `${sha}:${file}`], { env: gitEnv, timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT })).stdout;
  } catch { return undefined; }
}

/** @param {{ root: string, sha?: string }} place @param {string} file */
export async function hasCode({ root, sha }, file) {
  if (!sha) return stat(path.join(root, file)).then(() => true, () => false);
  return exec(await resolveBinary('git'), ['-C', root, 'cat-file', '-e', `${sha}:${file}`], { env: gitEnv, timeout: TIMEOUT_MS }).then(() => true, () => false);
}

export const hasGit = (/** @type {string} */ folder) => stat(path.join(folder, '.git')).then(() => true, () => false);

/** Git projects in the same folder as this one: where a team usually keeps the server's code. @param {string} root @param {number} limit */
export async function neighbourProjects(root, limit) {
  const parent = path.dirname(root);
  const folders = (await readdir(parent, { withFileTypes: true }).catch(() => [])).filter(item => item.isDirectory() && !item.name.startsWith('.')).map(item => path.join(parent, item.name)).filter(folder => folder !== root);
  const versioned = await Promise.all(folders.map(hasGit));
  return folders.filter((_folder, at) => versioned[at]).slice(0, limit);
}
