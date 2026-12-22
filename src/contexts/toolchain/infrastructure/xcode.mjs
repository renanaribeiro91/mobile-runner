// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { readdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';

const run = promisify(execFile);

/**
 * What the Mac's Xcode really is, by asking it: macOS ships /usr/bin/xcodebuild as a shortcut that answers only when an Xcode is selected and its terms accepted.
 * `ok` with the version, or why not: MISSING (no Xcode on the Mac), NOT_SELECTED (an Xcode is in /Applications but the command-line tools point elsewhere), LICENSE (terms not accepted yet).
 * The environment is the process's own (DEVELOPER_DIR included), as the builds see it: an Xcode chosen by DEVELOPER_DIR is the selected one.
 * @param {{ env?: NodeJS.ProcessEnv, exec?: (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<{ stdout: string }>, resolve?: typeof resolveBinary, apps?: () => Promise<string[]> }} [options]
 * @returns {Promise<{ ok: true, version: string } | { ok: false, reason: 'MISSING' | 'NOT_SELECTED' | 'LICENSE' }>}
 */
export async function probeXcode({ env = process.env, exec = (file, args, childEnv) => run(file, args, { timeout: 15000, env: childEnv }), resolve = resolveBinary, apps = () => readdir('/Applications').catch(() => []) } = {}) {
  const installed = async () => (await apps()).some(name => /^Xcode.*\.app$/.test(name));
  let binary;
  try { binary = await resolve('xcodebuild', { extraDirs: ['/usr/bin'] }); } catch { return { ok: false, reason: await installed() ? 'NOT_SELECTED' : 'MISSING' }; }
  try {
    const { stdout } = await exec(binary, ['-version'], xcodeEnv(env));
    const version = /^Xcode\s+(\S+)/m.exec(stdout)?.[1];
    return version ? { ok: true, version } : { ok: false, reason: 'MISSING' };
  } catch (error) {
    const text = `${/** @type {any} */ (error)?.stderr ?? ''}${/** @type {any} */ (error)?.stdout ?? ''}`;
    if (/license|agreed to/i.test(text)) return { ok: false, reason: 'LICENSE' };
    return { ok: false, reason: await installed() ? 'NOT_SELECTED' : 'MISSING' };
  }
}

/** The environment every call to Xcode's tools gets, the probe and the simulator-runtime install alike: the process's own, DEVELOPER_DIR included. */
export const xcodeEnv = (env = process.env, lang = 'C') => ({ ...env, LANG: lang });

export const XCODE_PROBLEMS = Object.freeze({
  MISSING: 'XCODE_REQUIRED',
  NOT_SELECTED: 'XCODE_NOT_SELECTED',
  LICENSE: 'XCODE_LICENSE_REQUIRED',
});
