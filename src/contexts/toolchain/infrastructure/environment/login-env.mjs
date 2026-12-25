// @ts-check
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { execFile } from '../../../../shared/process/execution/child.mjs';

/** What a terminal profile (`~/.zshrc`, `~/.bash_profile`) sets that an app opened from the Dock never reads, and that native builds depend on. */
const KEYS = new Set(['ANDROID_HOME', 'ANDROID_SDK_ROOT', 'JAVA_HOME', 'GRADLE_USER_HOME', 'GRADLE_OPTS', 'SSH_AUTH_SOCK', 'PATH', 'NODE_EXTRA_CA_CERTS', 'JAVA_TOOL_OPTIONS', 'OVERRIDE_JAVA_VERSION']);
/** Proxy settings in either case (`HTTPS_PROXY`, `https_proxy`, `NO_PROXY`) and the Gradle properties a profile exports (`ORG_GRADLE_PROJECT_*`). */
const wanted = key => KEYS.has(key) || /^(?:http|https|ftp|all|no)_proxy$/i.test(key) || /^ORG_GRADLE_PROJECT_\w+$/.test(key);
/** The SSH agent's address is a path on this computer, not a credential, whatever its name says. */
const SSH_AGENT = 'SSH_AUTH_SOCK';
/** A value that carries a credential (a proxy with `user:password@`, a token, a Gradle property named like one) is used in memory and never written to disk. */
const carriesCredential = (key, value) => key !== SSH_AGENT && (/(?:TOKEN|SECRET|PASS|CRED|KEY|AUTH)/i.test(key) || /\/\/[^/\s@]*:[^/\s@]*@/.test(value) || /pass(?:word)?\s*=/i.test(value));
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
  const script = `printf '${MARK}\\0'; env -0`;
  try {
    const { stdout } = await exec(shellOf(env, platform), ['-i', '-l', '-c', script], { timeout: timeoutMs, maxBuffer: 1024 * 1024, shell: false, env: { ...env, TERM: 'dumb' } });
    const body = stdout.split(`${MARK}\0`)[1] ?? '';
    return Object.fromEntries(body.split('\0').map(part => /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/s.exec(part)).filter(found => found && wanted(found[1])).map(found => [found?.[1], found?.[2]]));
  } catch { return {}; }
}

const PROFILES = ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.bash_profile', '.bashrc', '.profile'];
const MAX_AGE_MS = 24 * 3600000;

/** Who the terminal's answer belongs to: the shell and the profile files it reads (their size and date); an edit to any of them asks again. */
async function profileFingerprint(env, platform) {
  const home = env.HOME ?? os.homedir();
  const stamps = await Promise.all(PROFILES.map(name => stat(path.join(home, name)).then(info => `${name}:${info.size}:${info.mtimeMs}`, () => '')));
  return [shellOf(env, platform), ...stamps].join('|');
}

/**
 * The terminal's variables, kept on disk while the shell's profile files are the same: a profile that takes seconds to start (nvm, compinit) costs
 * them once, not on every opening of the app. A copy older than a day answers at once and is renewed behind; an edited profile is read before answering.
 * A terminal that does not answer in time (busy computer) gives the last copy, never an empty answer over a good one.
 * @param {{ platform?: string, env?: NodeJS.ProcessEnv, file?: string, read?: typeof readLoginEnv, now?: () => number }} [options]
 */
export async function readLoginEnvCached({ platform = process.platform, env = process.env, file = path.join(dataDir, 'login-env.json'), read = readLoginEnv, now = Date.now } = {}) {
  if (platform === 'win32') return {};
  const fingerprint = await profileFingerprint(env, platform).catch(() => '');
  const saved = await readFile(file, 'utf8').then(JSON.parse, () => null);
  const kept = saved?.vars && typeof saved.vars === 'object' ? saved.vars : {};
  const ask = async () => {
    const vars = await read({ platform, env });
    if (!Object.keys(vars).length) return kept;
    if (Object.entries(vars).some(([key, value]) => carriesCredential(key, value))) await unlink(file).catch(() => {});
    else if (fingerprint) await mkdir(path.dirname(file), { recursive: true }).then(() => writeFile(file, JSON.stringify({ fingerprint, at: now(), vars }), { mode: 0o600 })).catch(() => {});
    return vars;
  };
  const current = fingerprint && saved?.fingerprint === fingerprint && Object.keys(kept).length && (env[SSH_AGENT] || !kept[SSH_AGENT] || existsSync(kept[SSH_AGENT]));
  if (!current) return ask();
  if (now() - saved.at >= MAX_AGE_MS) ask().catch(() => {});
  return kept;
}

/** @type {Promise<Record<string, string>> | undefined} */
let cached;
/**
 * The process environment completed with the terminal's own: a variable the app already has wins; the terminal fills what is missing, and its PATH
 * directories go after the app's own. Asked once per run of the app.
 * @param {NodeJS.ProcessEnv} [base] @param {{ load?: () => Promise<Record<string, string>> }} [options]
 */
export async function withLoginEnv(base = process.env, { load } = {}) {
  const shell = load ? await load() : await (cached ??= readLoginEnvCached());
  const completed = { ...base };
  const pathKey = Object.keys(base).find(key => key.toLowerCase() === 'path') ?? 'PATH';
  for (const [key, value] of Object.entries(shell)) {
    if (key === 'PATH') {
      const have = new Set((base[pathKey] ?? '').split(path.delimiter));
      completed[pathKey] = [base[pathKey], ...value.split(path.delimiter).filter(dir => dir && !have.has(dir))].filter(Boolean).join(path.delimiter);
    } else if (!base[key] && !(/_proxy$/i.test(key) && (base[key.toUpperCase()] || base[key.toLowerCase()]))) completed[key] = value;
  }
  return completed;
}
