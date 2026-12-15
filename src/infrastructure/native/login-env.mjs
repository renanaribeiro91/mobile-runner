// @ts-check
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile } from '../process/child.mjs';

/** What a terminal profile (`~/.zshrc`, `~/.bash_profile`) sets that an app opened from the Dock never reads, and that native builds depend on. */
const KEYS = ['ANDROID_HOME', 'ANDROID_SDK_ROOT', 'JAVA_HOME', 'GRADLE_USER_HOME', 'GRADLE_OPTS', 'SSH_AUTH_SOCK', 'PATH'];
const MARK = '@@runner-env@@';

/** @param {NodeJS.ProcessEnv} env @param {string} platform */
const shellOf = (env, platform) => {
  const own = env.SHELL;
  if (own && path.isAbsolute(own) && existsSync(own)) return own;
  return platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
};

/** @param {string} file @param {string[]} args @param {object} options @returns {Promise<{ stdout: string }>} */
const run = (file, args, options) => new Promise((resolve, reject) => execFile(file, args, options, (error, stdout) => error ? reject(error) : resolve({ stdout: String(stdout) })));

/**
 * The variables of KEYS as the person's own login shell has them; empty on Windows (the system environment is already complete there), when no shell
 * answers in time, or when it prints nothing usable. A profile that prompts or hangs costs the timeout once, never a failed build.
 * @param {{ platform?: string, env?: NodeJS.ProcessEnv, exec?: typeof run, timeoutMs?: number }} [options]
 * @returns {Promise<Record<string, string>>}
 */
export async function readLoginEnv({ platform = process.platform, env = process.env, exec = run, timeoutMs = 20000 } = {}) {
  if (platform === 'win32') return {};
  const script = `printf '${MARK}\\0${KEYS.map(key => `${key}=%s\\0`).join('')}' ${KEYS.map(key => `"\$${key}"`).join(' ')}`;
  try {
    const { stdout } = await exec(shellOf(env, platform), ['-i', '-l', '-c', script], { timeout: timeoutMs, maxBuffer: 1024 * 1024, shell: false, env: { ...env, TERM: 'dumb' } });
    const body = stdout.split(`${MARK}\0`)[1] ?? '';
    return Object.fromEntries(body.split('\0').map(part => /^([A-Z_]+)=(.+)$/s.exec(part)).filter(Boolean).map(found => [found?.[1], found?.[2]]));
  } catch { return {}; }
}

/** @type {Promise<Record<string, string>> | undefined} */
let cached;
/**
 * The process environment completed with the terminal's own: a variable the app already has wins; the terminal fills what is missing, and its PATH
 * directories go after the app's own. Asked once per run of the app.
 * @param {NodeJS.ProcessEnv} [base] @param {{ load?: () => Promise<Record<string, string>> }} [options]
 */
export async function withLoginEnv(base = process.env, { load } = {}) {
  const shell = load ? await load() : await (cached ??= readLoginEnv());
  const completed = { ...base };
  const pathKey = Object.keys(base).find(key => key.toLowerCase() === 'path') ?? 'PATH';
  for (const [key, value] of Object.entries(shell)) {
    if (key === 'PATH') {
      const have = new Set((base[pathKey] ?? '').split(path.delimiter));
      completed[pathKey] = [base[pathKey], ...value.split(path.delimiter).filter(dir => dir && !have.has(dir))].filter(Boolean).join(path.delimiter);
    } else if (!base[key]) completed[key] = value;
  }
  return completed;
}
