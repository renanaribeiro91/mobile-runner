// @ts-check
import { execFile } from '../../../../../shared/process/execution/child/child.mjs';
import { createHash } from 'node:crypto';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { toolchainRoot } from '../../../../toolchain/infrastructure/environment/tools/toolchains.mjs';
import { COMPILE_MS } from './mirroring-helper.constants.mjs';
import { MIRROR_SOURCE } from './mirror-source.constants.mjs';

/** Where the compiled helper lives: one folder per version of its source, so a changed source is rebuilt and the old one is left alone. */
const helperDir = (/** @type {string} */ source = MIRROR_SOURCE, root = path.join(toolchainRoot, 'mirror')) => path.join(root, createHash('sha256').update(source).digest('hex').slice(0, 16));

/**
 * Compiles the helper once into `dataDir` with the Swift compiler that ships with Xcode (or the command line tools); nothing is installed.
 * `files` are written beside the source and `args` tells the compiler about them.
 * @param {{ root?: string, source?: string, files?: Record<string, string>, args?: (directory: string) => string[], compile?: (swiftc: string, args: string[], timeout: number) => Promise<void>, compileMs?: number }} [deps] @returns {Promise<string>} the path of the program
 */
export function ensureHelper({ root, source = MIRROR_SOURCE, files = {}, args = () => [], compile = defaultCompile, compileMs = COMPILE_MS } = {}) {
  const directory = helperDir([source, ...Object.values(files)].join(''), root);
  // Two phones shown together ask for the same program: they wait for one compile.
  const pending = compiling.get(directory) ?? compileHelper({ directory, source, files, args: args(directory), compile, compileMs }).finally(() => compiling.delete(directory));
  compiling.set(directory, pending);
  return pending;
}

/** @type {Map<string, Promise<string>>} */
const compiling = new Map();

/** @param {{ directory: string, source: string, files: Record<string, string>, args: string[], compile: (swiftc: string, args: string[], timeout: number) => Promise<void>, compileMs: number }} options */
async function compileHelper({ directory, source, files, args, compile, compileMs }) {
  const binary = path.join(directory, 'mr-mirror');
  if (await access(binary).then(() => true, () => false)) return binary;
  const swiftc = await resolveBinary('swiftc', { extraDirs: ['/usr/bin'] }).catch(() => { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'swiftc' }); });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'mr-mirror.swift');
  await writeFile(file, source, { mode: 0o600 });
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(directory, name), text, { mode: 0o600 });
  // Another Runner may be compiling the same program: each writes its own file.
  const partial = `${binary}.${process.pid}.partial`;
  try { await compile(swiftc, ['-O', '-swift-version', '5', ...args, '-o', partial, file], compileMs); }
  catch (error) { await rm(partial, { force: true }); throw new RunnerError('MIRRORING_HELPER_FAILED', { reason: /** @type {any} */ (error)?.killed ? `o compilador passou de ${Math.round(compileMs / 1000)} s sem terminar (leva uns 5 s); feche o Xcode e o que estiver compilando e tente de novo` : String(/** @type {any} */ (error)?.stderr ?? /** @type {any} */ (error)?.message ?? '').split('\n').find(line => /error:/.test(line))?.replace(/\/[^\s:]+\//g, '').slice(0, 200) || 'o compilador não respondeu' }); }
  await rename(partial, binary);
  return binary;
}

const defaultCompile = (/** @type {string} */ swiftc, /** @type {string[]} */ args, /** @type {number} */ timeout) => new Promise((resolve, reject) => {
  execFile(swiftc, args, { timeout, maxBuffer: 4 << 20 }, error => error ? reject(error) : resolve(undefined));
});

/**
 * Runs one helper command and parses its JSON line. A helper that exits 2 says in its message that the window is not ready; any other failure is a helper failure.
 * @param {string} binary @param {string[]} args @param {{ input?: string, timeoutMs?: number }} [options]
 */
export function runHelper(binary, args, { input, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, { timeout: timeoutMs, maxBuffer: 8 << 20 }, (error, stdout, stderr) => {
      if (error) return reject(/not-ready/.test(String(stderr)) ? new RunnerError('MIRRORING_NOT_READY', { reason: 'a janela do iPhone Mirroring sumiu: abra o app iPhone Mirroring e deixe a janela visível' }) : new RunnerError('MIRRORING_HELPER_FAILED', { reason: String(stderr).trim().slice(0, 200) || 'o programa de apoio falhou' }));
      try { resolve(JSON.parse(stdout.trim().split('\n').at(-1) ?? '')); } catch { reject(new RunnerError('MIRRORING_HELPER_FAILED', { reason: 'o programa de apoio respondeu algo ilegível' })); }
    });
    child.stdin?.end(input ?? '');
  });
}
