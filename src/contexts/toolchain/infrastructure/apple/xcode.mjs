// @ts-check
import { exec as run } from '../../../../shared/process/execution/child/child.mjs';
import { readdir } from 'node:fs/promises';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';

/**
 * What the Mac's Xcode really is, by asking it: macOS ships /usr/bin/xcodebuild as a shortcut that answers only when an Xcode is selected and its terms accepted.
 * `ok` with the version, or why not: MISSING (no Xcode on the Mac), NOT_SELECTED (an Xcode is in /Applications but the command-line tools point elsewhere), LICENSE (terms not accepted yet).
 * The environment is the process's own (DEVELOPER_DIR included), as the builds see it: an Xcode chosen by DEVELOPER_DIR is the selected one.
 * @param {{ env?: NodeJS.ProcessEnv, exec?: (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<{ stdout: string }>, resolve?: typeof resolveBinary, apps?: () => Promise<string[]>, adopt?: boolean }} [options]
 * @returns {Promise<{ ok: true, version: string } | { ok: false, reason: 'MISSING' | 'NOT_SELECTED' | 'LICENSE' }>}
 */
export async function probeXcode({ env = process.env, exec = (file, args, childEnv) => run(file, args, { timeout: 15000, env: childEnv }), resolve = resolveBinary, apps = () => readdir('/Applications').catch(() => []), adopt = env === process.env } = {}) {
  const installed = async () => (await apps()).some(name => /^Xcode.*\.app$/.test(name));
  let binary;
  try { binary = await resolve('xcodebuild', { extraDirs: ['/usr/bin'] }); } catch { return { ok: false, reason: await installed() ? 'NOT_SELECTED' : 'MISSING' }; }
  try {
    const { stdout } = await exec(binary, ['-version'], xcodeEnv(env));
    const version = /^Xcode\s+(\S+)/m.exec(stdout)?.[1];
    return version ? await accepted({ version, env, exec, binary }) : { ok: false, reason: 'MISSING' };
  } catch (error) {
    const own = adopt && await adoptXcode({ env, exec, binary, names: await apps() });
    if (own) return accepted({ version: own.version, env, exec, binary });
    if (asksForTerms(error)) return { ok: false, reason: 'LICENSE' };
    return { ok: false, reason: await installed() ? 'NOT_SELECTED' : 'MISSING' };
  }
}

const asksForTerms = (/** @type {any} */ error) => /license|agreed to/i.test(`${error?.stderr ?? ''}${error?.stdout ?? ''}`);

/** Xcode tells its version even with the terms pending, as after each new major version, and then refuses everything else (the simulator, git, the builds): the terms are asked apart. @param {{ version: string, env: NodeJS.ProcessEnv, exec: (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<{ stdout: string }>, binary: string }} found @returns {Promise<{ ok: true, version: string } | { ok: false, reason: 'LICENSE' }>} */
const accepted = ({ version, env, exec, binary }) => exec(binary, ['-license', 'check'], xcodeEnv(env)).then(() => ({ ok: true, version }), error => asksForTerms(error) ? { ok: false, reason: 'LICENSE' } : { ok: true, version });

/** An Xcode that is on the Mac but not selected works by naming it: the Runner points its own programs at it, and the Mac's selection (which asks for an administrator) stays as it is. @param {{ env: NodeJS.ProcessEnv, exec: (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<{ stdout: string }>, binary: string, names: string[] }} options */
async function adoptXcode({ env, exec, binary, names }) {
  for (const name of names.filter(item => /^Xcode.*\.app$/.test(item)).sort((a, b) => a.length - b.length)) {
    const chosen = { ...env, DEVELOPER_DIR: `/Applications/${name}/Contents/Developer` };
    const version = await exec(binary, ['-version'], xcodeEnv(chosen)).then(({ stdout }) => /^Xcode\s+(\S+)/m.exec(stdout)?.[1], () => null);
    if (version) { env.DEVELOPER_DIR = chosen.DEVELOPER_DIR; return /** @type {const} */ ({ ok: true, version }); }
  }
  return null;
}

/** The environment every call to Xcode's tools gets, the probe and the simulator-runtime install alike: the process's own, DEVELOPER_DIR included. */
export const xcodeEnv = (env = process.env, lang = 'C') => ({ ...env, LANG: lang });

