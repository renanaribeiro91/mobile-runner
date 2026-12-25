import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from '../../../../shared/process/execution/child.mjs';
import os from 'node:os';
import path from 'node:path';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { inside, ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';

// Único lugar com a URL de fallback. Usada só quando o npm do usuário não define registry.
// npm's own default: a private registry comes from the project's .npmrc, the user's ~/.npmrc or the Runner settings.
export const FALLBACK_REGISTRY_URL = 'https://registry.npmjs.org/';

/** The token saved in the Runner vault is for the team's private registry; it never goes to the public npm registry. */
export function vaultTokenApplies(registryUrl) {
  return new URL(registryUrl).host !== new URL(FALLBACK_REGISTRY_URL).host;
}

export function parseNpmrc(text) {
  const entries = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const at = line.indexOf('=');
    // npm reads a bare key (`legacy-peer-deps`) as true.
    if (at < 0) { entries[line] = 'true'; continue; }
    if (at === 0) continue;
    entries[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return entries;
}

// Lê a configuração do npm do próprio usuário (nunca grava nada e nunca devolve valores de token para logs).
export async function readUserNpmrc({ home = os.homedir(), env = process.env } = {}) {
  const file = env.NPM_CONFIG_USERCONFIG ?? path.join(home, '.npmrc');
  try { return parseNpmrc(await readFile(file, 'utf8')); } catch { return {}; }
}

// npm precedence with the Runner's corporate registry setting between project and user config.
/** @param {{ npmrc?: { registry?: string }, env?: Record<string, string | undefined>, project?: { registry?: string, scopes?: object }, configured?: string | null }} [options] */
export function resolveRegistryUrl({ npmrc = {}, env = process.env, project = {}, configured } = {}) {
  const candidate = env.npm_config_registry ?? project.registry ?? configured ?? npmrc.registry ?? FALLBACK_REGISTRY_URL;
  const url = new URL(candidate);
  requireHttps(url);
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}

/** Registry routing a project commits in its .npmrc; credentials there are ignored. A declared but unusable URL is an error, never a silent switch to another registry. */
export function projectRegistryConfig(text) {
  const parsed = text ? parseNpmrc(text) : {};
  const result = { scopes: {} };
  for (const [key, value] of Object.entries(parsed)) {
    if (key !== 'registry' && !/^@[a-z0-9][\w.-]*:registry$/i.test(key)) continue;
    try { const url = new URL(value); requireHttps(url); } catch { throw new RunnerError('CONFIG_INVALID', { field: key }); }
    const normalized = value.endsWith('/') ? value : `${value}/`;
    if (key === 'registry') result.registry = normalized; else result.scopes[key] = normalized;
  }
  return result;
}

function requireHttps(url) {
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new TypeError('invalid registry URL');
}

// Chave do npm para o token deste registry: //host/caminho/:_authToken
export function tokenKeyFor(registryUrl) {
  const url = new URL(registryUrl);
  requireHttps(url);
  const pathname = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  return `//${url.host}${pathname}:_authToken`;
}

// Retorna só o status. O valor do token nunca sai desta função.
export function registryAuthStatus(registryUrl, npmrc) {
  const key = tokenKeyFor(registryUrl);
  const present = typeof npmrc[key] === 'string' && npmrc[key].length > 0;
  return present
    ? { status: 'ok', registry: registryUrl, tokenKey: key }
    : { status: 'missing', registry: registryUrl, tokenKey: key,
        message: `Sem credencial para ${registryUrl}.` };
}

// Erros de cadeia TLS que indicam certificado intermediário ausente no servidor do registry.
export const TLS_CHAIN_ERRORS = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY']);

// Relaxamento de TLS somente para processos npm falando com o host do registry configurado.
// Respeita strict-ssl do próprio usuário (arquivo ou ambiente). Nunca usa NODE_TLS_REJECT_UNAUTHORIZED.
export function registryTlsEnv({ registryUrl, npmrc = {}, env = process.env, chainError = null, allowRelaxation = true }) {
  const userSet = Object.hasOwn(npmrc, 'strict-ssl') || env.npm_config_strict_ssl !== undefined;
  if (userSet || !chainError || !TLS_CHAIN_ERRORS.has(chainError) || !allowRelaxation) {
    return { env: {}, relaxed: false, warning: chainError && TLS_CHAIN_ERRORS.has(chainError) && !allowRelaxation ? { code: 'TLS_CHAIN_INCOMPLETE', host: new URL(registryUrl).host, relaxed: false } : null };
  }
  return { env: { npm_config_strict_ssl: 'false' }, relaxed: true, warning: { code: 'TLS_CHAIN_INCOMPLETE', host: new URL(registryUrl).host, relaxed: true,
    fix: 'Instale neste computador o certificado do servidor (numa empresa, quem fornece é a TI) ou peça que o servidor publique a cadeia completa.' } };
}

const PING_CONFIG_KEYS = ['strict-ssl', 'cafile', 'ca', 'proxy', 'https-proxy', 'noproxy', 'always-auth'];
const PING_ENV_KEYS = ['PATH', 'SystemRoot', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY',
  'https_proxy', 'http_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_SYSTEM_CA',
  'npm_config_ca', 'npm_config_cafile', 'npm_config_proxy', 'npm_config_https_proxy',
  'npm_config_noproxy'];

function configLine(key, value) {
  requireCondition(typeof value === 'string' && !/[\r\n\0]/.test(value), 'CONFIG_INVALID');
  if (key === 'strict-ssl' || key === 'always-auth') {
    requireCondition(['true', 'false'].includes(value), 'CONFIG_INVALID');
  }
  return `${key}=${value}`;
}

async function runNpmPing(node, directory, childEnv, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(node.nodePath, [node.npmCliPath, 'ping'], {
        cwd: directory, env: childEnv, shell: false, stdio: ['ignore', 'ignore', 'pipe'],
      });
    } catch {
      resolve({ status: 'blocked', code: 'PROBE_UNAVAILABLE' });
      return;
    }
    let failedToSpawn = false;
    let timedOut = false;
    let cancelled = false;
    let stderr = '';
    child.stderr?.on('data', chunk => {
      // Inspect only bounded diagnostic codes in memory; never return or log npm output.
      if (stderr.length < 8192) stderr += chunk.toString('utf8').slice(0, 8192 - stderr.length);
    });
    const abort = () => { cancelled = true; child.kill('SIGKILL'); };
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    child.once('error', () => { failedToSpawn = true; });
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (cancelled) { reject(new RunnerError('PREFLIGHT_CANCELLED')); return; }
      if (failedToSpawn) { resolve({ status: 'blocked', code: 'PROBE_UNAVAILABLE' }); return; }
      const httpStatus = timedOut ? undefined : /\bcode E([45]\d\d)\b/.exec(stderr)?.[1];
      // A server without the ping page answers 404 or 405: it was reached all the same.
      if (code === 0 && !timedOut || httpStatus === '404' || httpStatus === '405') {
        resolve({ status: 'ok', authenticationVerified: false });
        return;
      }
      const tlsChainError = [...TLS_CHAIN_ERRORS].sort((a, b) => b.length - a.length)
        .find(value => stderr.includes(value));
      const authRejected = /\b(?:E401|E403|401 Unauthorized|403 Forbidden)\b/i.test(stderr);
      resolve({ status: 'blocked', code: authRejected ? 'REGISTRY_AUTH_MISSING' : 'REGISTRY_UNREACHABLE',
        ...(tlsChainError ? { tlsChainError } : {}), ...(timedOut ? { timedOut: true } : {}), ...(httpStatus && !authRejected ? { httpStatus } : {}) });
    });
  });
}

/** Refuses what could write outside the disposable folder or put a value in the wrong place. */
function checkPing({ registryUrl, node, timeoutMs, root, signal }) {
  // No credentials in argv or the public result; reject npmrc line injection.
  requireCondition(typeof registryUrl === 'string' && registryUrl.length > 0 &&
    registryUrl.trim() === registryUrl && !/[\r\n\0]/.test(registryUrl), 'CONFIG_INVALID');
  requireCondition(typeof node?.nodePath === 'string' && path.isAbsolute(node.nodePath) &&
    typeof node.npmCliPath === 'string' && path.isAbsolute(node.npmCliPath), 'NODE_RUNTIME_MISSING');
  requireCondition(Number.isSafeInteger(timeoutMs) && timeoutMs >= 100 && timeoutMs <= 60000, 'CONFIG_INVALID');
  requireCondition(path.isAbsolute(root) && (path.resolve(root) === path.resolve(dataDir) ||
    inside(path.resolve(dataDir), path.resolve(root))), 'RUNNER_OWNERSHIP_REQUIRED');
  if (signal?.aborted) throw new RunnerError('PREFLIGHT_CANCELLED');

}

/** The .npmrc of one ping: the server, the person's own network choices and the token, each on its own checked line. */
function pingConfig(registry, npmrc, token) {
  const registryToken = token ?? npmrc[tokenKeyFor(registry)];
  const lines = [`registry=${registry}`];
  for (const key of PING_CONFIG_KEYS) {
    if (Object.hasOwn(npmrc, key)) lines.push(configLine(key, npmrc[key]));
  }
  if (registryToken !== undefined) {
    requireCondition(typeof registryToken === 'string' && registryToken.length > 0, 'CONFIG_INVALID');
    lines.push(configLine(tokenKeyFor(registry), registryToken));
  }
  return `${lines.join('\n')}\n`;
}

/** Everything npm writes stays in `directory`. */
function pingEnv({ directory, configPath, globalConfigPath, node, env, tlsEnv, timeoutMs }) {
  const childEnv = {
    HOME: directory, USERPROFILE: directory, TMPDIR: directory, TEMP: directory, TMP: directory,
    npm_config_userconfig: configPath,
    npm_config_globalconfig: globalConfigPath,
    npm_config_cache: path.join(directory, 'cache'),
    npm_config_logs_max: '0', npm_config_loglevel: 'error',
    npm_config_update_notifier: 'false', npm_config_fetch_retries: '0',
    npm_config_fetch_timeout: String(timeoutMs),
  };
  for (const key of PING_ENV_KEYS) {
    if (typeof env[key] === 'string') childEnv[key] = env[key];
  }
  childEnv.PATH = [path.dirname(node.nodePath), childEnv.PATH ?? ''].join(path.delimiter);
  if (env.npm_config_strict_ssl !== undefined) {
    childEnv.npm_config_strict_ssl = configLine('strict-ssl', env.npm_config_strict_ssl).split('=')[1];
  }
  Object.assign(childEnv, tlsEnv);
  return childEnv;
}

/**
 * Checks registry reachability with the resolved Node/npm runtime. A successful
 * npm ping does not prove that the registry required authentication.
 * All npm config/cache/output is confined to a private, disposable dataDir folder.
 * @param {{ registryUrl?: string, node?: { nodePath: string, npmCliPath: string }, token?: string, npmrc?: object,
 *   env?: Record<string, string | undefined>, root?: string, timeoutMs?: number, signal?: AbortSignal, chainError?: string | null,
 *   allowRegistryTlsRelaxation?: boolean }} [options]
 */
export async function pingRegistry({ registryUrl, node, token, npmrc = {}, env = process.env,
  root = dataDir, timeoutMs = 5000, signal, chainError = null,
  allowRegistryTlsRelaxation = false,
} = {}) {
  checkPing({ registryUrl, node, timeoutMs, root, signal });
  const registry = resolveRegistryUrl({ npmrc: { registry: registryUrl }, env: {} });
  const config = pingConfig(registry, npmrc, token);
  const tls = registryTlsEnv({ registryUrl: registry, npmrc, env, chainError,
    allowRelaxation: allowRegistryTlsRelaxation });
  await mkdir(root, { recursive: true, mode: 0o700 });
  const parent = await ownedPath(root, 'registry-ping');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(path.join(parent, 'ping-'));
  try {
    const configPath = path.join(directory, '.npmrc'), globalConfigPath = path.join(directory, 'global.npmrc');
    await writeFile(configPath, config, { flag: 'wx', mode: 0o600 });
    await writeFile(globalConfigPath, '', { flag: 'wx', mode: 0o600 });
    const childEnv = pingEnv({ directory, configPath, globalConfigPath, node, env, tlsEnv: tls.env, timeoutMs });
    const result = await runNpmPing(node, directory, childEnv, timeoutMs, signal);
    return { ...result, ...(tls.warning ? { tlsWarning: tls.warning } : {}) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
