import { randomUUID } from 'node:crypto';
import { access, mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { DISK_FULL_OUTPUT, freeBytesOf } from '../../../../shared/files/disk-free.mjs';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { rename } from '../../../../shared/files/raw-fs.mjs';
import { spawn } from '../../../../shared/process/execution/child.mjs';
import { networkFailureOf } from '../../../../shared/process/failures/network-failure.mjs';
import { killTree } from '../../../../shared/process/termination/kill-tree.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';
import { sanitizeLogEvent } from '../../../../shared/text/sanitize.mjs';
import { readUserNpmrc, registryTlsEnv } from './registry.mjs';

const INSTALLER_CACHES = ['npm-cache', 'yarn-cache', 'yarn-berry', 'pnpm-store', 'pnpm-cache'];
export const cachesOf = install => install.manager === 'pnpm' ? ['pnpm-store', 'pnpm-cache'] : install.manager === 'yarn' ? [install.berry ? 'yarn-berry' : 'yarn-cache'] : ['npm-cache'];

export function npmFailureCode(stderr) {
  // A full disk breaks the install whatever else the installer printed after it.
  if (DISK_FULL_OUTPUT.test(stderr)) return 'DEPENDENCY_DISK_FULL';
  if (/\bE(?:401|403)\b|ENEEDAUTH|ERR_PNPM_FETCH_40[13]|HTTP code 40[13]|Request failed \\?"40[13]/.test(stderr)) return 'REGISTRY_AUTH_MISSING';
  // The source commit's package.json and lockfile disagree: fix the repository, not the Runner or network.
  if (/can only install packages when your package\.json and package-lock\.json|ERR_PNPM_OUTDATED_LOCKFILE|Your lockfile needs to be updated|YN0028/.test(stderr)) return 'DEPENDENCY_LOCK_OUT_OF_SYNC';
  // A cached tarball that no longer matches its recorded integrity: the Runner's own cache is at fault, not the project.
  if (/\bEINTEGRITY\b|ERR_PNPM_TARBALL_INTEGRITY|Integrity check failed for|YN0018/.test(stderr)) return 'DEPENDENCY_CACHE_CORRUPT';
  if (/\bERESOLVE\b|\bETARGET\b|\bE404\b|\bEUSAGE\b|ci can only install/.test(stderr)) return 'DEPENDENCY_INSTALL_FAILED';
  if (networkFailureOf(stderr) === 'certificate') return 'REGISTRY_CERTIFICATE_UNKNOWN';
  // Only a recognised network failure blames the network; anything else points at the session log.
  if (/\bE(?:CONNRESET|CONNREFUSED|TIMEDOUT|NOTFOUND|AI_AGAIN|NETUNREACH|HOSTUNREACH|SOCKETTIMEDOUT)\b|npm (?:error|ERR!) network/i.test(stderr)) return 'REGISTRY_UNREACHABLE';
  return 'DEPENDENCY_INSTALL_FAILED';
}

/** Below this the install cannot finish; stopping here spares the minutes npm spends failing file by file. */
export const INSTALL_MIN_FREE_BYTES = 256 * 1024 ** 2;

const DISK_CHECK_MS = 3000;

/** Keeps only the output tail: enough for the causal error, bounded in memory. */
export function runInstaller(file, args, { cwd, env, signal, freeBytes = freeBytesOf }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(file, args, { cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let failure, diskFull = false, stderr = '';
    // yarn Berry reports its errors on stdout.
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-16384); });
    const abort = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    const diskWatch = setInterval(() => {
      freeBytes(cwd).then(free => { if (free < INSTALL_MIN_FREE_BYTES && !diskFull) { diskFull = true; abort(); } }, () => {});
    }, DISK_CHECK_MS);
    diskWatch.unref();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    child.once('error', error => { failure = error; });
    child.once('close', code => {
      clearInterval(diskWatch);
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else if (failure) reject(failure);
      else if (code === 0 && !diskFull) resolve();
      else {
        const reason = diskFull ? 'DEPENDENCY_DISK_FULL' : npmFailureCode(stderr);
        const { cause, ...output } = installerFailure(stderr);
        // The installer's line for a full disk is its internal code; the Runner's message already names the cause.
        reject(new RunnerError(reason, reason === 'DEPENDENCY_DISK_FULL' ? output : { ...output, ...(cause ? { cause } : {}) }));
      }
    });
  });
}

// The installer's pointers to its own debug files under the Runner's cache, not part of the cause.
const INSTALLER_POINTER = /^(?:A complete log of this run|For a full report see|\/\S+\.(?:log|txt)$)/;

/** The installer's own error lines, in its words (warnings left out): they go to the session log, and the first that names the problem is the cause. */
export function installerFailure(output) {
  const lines = sanitizeLogEvent({ message: output }).message.split(/\r?\n/).map(line => line.trimEnd());
  const errors = lines.filter(line => /^(?:npm (?:error|ERR!)|\s*ERR_PNPM_|error\b|.*\bYN\d{4}:.*\berror\b)/i.test(line))
    .map(line => line.replace(/^npm (?:error|ERR!) ?/, ''))
    .filter(line => !INSTALLER_POINTER.test(line));
  const shown = (errors.length ? errors : lines.filter(Boolean).slice(-30)).join('\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
  const cause = shown.find(line => line && !/^code \S+$/.test(line));
  return { source: 'Instalação das dependências', output: shown, ...(cause ? { cause: cause.trim() } : {}) };
}

const oneLine = value => typeof value === 'string' && !/[\r\n\0]/.test(value);
const isScope = ([name, value]) => /^@[a-z0-9][\w.-]*:registry$/i.test(name) && /^https:\/\/[^\s]+$/.test(value);

/** The .npmrc the Runner writes. HOME is isolated, so it carries the user's TLS choices exactly as the preflight ping does. */
function npmrcLines({ url, registryUrl, token, flags, scopes, corporateCaFile, userNpmrc }) {
  const lines = [`registry=${registryUrl}`];
  if (token) lines.push(`//${url.host}${url.pathname.endsWith('/') ? url.pathname : url.pathname + '/'}:_authToken=${token}`);
  for (const [key, value] of flags) lines.push(`${key}=${value}`);
  for (const [key, value] of Object.entries(scopes)) if (isScope([key, value])) lines.push(`${key}=${value}`);
  // Lockfiles may resolve tarballs on other hosts (e.g. an artifact mirror); reuse only the user's own per-host tokens.
  for (const [name, value] of Object.entries(userNpmrc)) {
    if (/^\/\/[^\s]+?\/?:_authToken$/.test(name) && value && oneLine(value) &&
      !lines.some(line => line.startsWith(`${name}=`))) lines.push(`${name}=${value}`);
  }
  for (const name of ['strict-ssl', 'cafile']) {
    const value = userNpmrc[name];
    if (name === 'cafile' && corporateCaFile) continue;
    if (oneLine(value)) lines.push(`${name}=${value}`);
  }
  if (corporateCaFile) lines.push(`cafile=${corporateCaFile}`);
  return lines;
}

/** yarn reads TLS choices from its own variables, not from .npmrc; Berry rejects the classic names. */
function yarnTlsOf(lines, tlsEnv) {
  // The relaxation chosen for an incomplete chain reaches yarn from the same source as npm and pnpm.
  const strict = tlsEnv.npm_config_strict_ssl ?? lines.findLast(item => item.startsWith('strict-ssl='))?.slice(11);
  const cafile = lines.findLast(item => item.startsWith('cafile='))?.slice(7);
  return berry => berry ? { ...(strict ? { YARN_ENABLE_STRICT_SSL: strict } : {}), ...(cafile ? { YARN_HTTPS_CA_FILE_PATH: cafile } : {}) }
    : { ...(strict ? { YARN_STRICT_SSL: strict } : {}), ...(cafile ? { YARN_CAFILE: cafile } : {}) };
}

/** HOME stays isolated, but the tarball and store caches persist: without them every install re-downloads everything. */
async function installerCaches(root) {
  const [npmCache, yarnCache, yarnBerry, pnpmStore, pnpmCache] = await Promise.all(INSTALLER_CACHES.map(name => ownedPath(root, name)));
  const caches = { npm_config_cache: npmCache, YARN_CACHE_FOLDER: yarnCache, YARN_GLOBAL_FOLDER: yarnBerry, npm_config_store_dir: pnpmStore, npm_config_cache_dir: pnpmCache };
  await mkdir(caches.npm_config_cache, { recursive: true, mode: 0o700 });
  return caches;
}

/** Berry takes scoped registries from .yarnrc.yml; tokens go by environment reference so no file holds them. */
function berryScopesOf(scopes, lines) {
  const scopeEnv = {}, berryScopes = {};
  for (const [name, value] of Object.entries(scopes).filter(isScope)) {
    const { host, pathname } = new URL(value);
    const scopeToken = lines.map(line => line.match(/^\/\/([^/]+?)(\/.*)?:_authToken=(.*)$/)).filter(found => found?.[1] === host && pathname.startsWith(found[2] ?? ''))
      .sort((a, b) => (b[2] ?? '').length - (a[2] ?? '').length)[0]?.[3];
    const variable = `MR_SCOPE_TOKEN_${Object.keys(berryScopes).length}`;
    berryScopes[name.slice(1, name.indexOf(':'))] = { npmRegistryServer: value, ...(scopeToken ? { npmAuthToken: `\${${variable}}` } : {}) };
    if (scopeToken) scopeEnv[variable] = scopeToken;
  }
  return { scopeEnv, berryScopes };
}

/** The package server settings every installer reads: the .npmrc the Runner generates (never the repository's) and the child environment. */
export async function installerConfig({ url, token, flags, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation, root }) {
  const registryUrl = url.href.endsWith('/') ? url.href : `${url.href}/`;
  const userNpmrc = await readUserNpmrc();
  const lines = npmrcLines({ url, registryUrl, token, flags, scopes, corporateCaFile, userNpmrc });
  const { env: tlsEnv, warning: tlsWarning } = registryTlsEnv({ registryUrl, npmrc: userNpmrc, env: process.env, chainError: chainError ?? null, allowRelaxation: allowRegistryTlsRelaxation });
  if (tlsWarning?.relaxed) console.error(`[runner] TLS_CHAIN_INCOMPLETE (registry host ${tlsWarning.host}): relaxamento de strict-ssl ativo somente para os instaladores deste registry. ${tlsWarning.fix}`);
  const yarnTls = yarnTlsOf(lines, tlsEnv);
  const caches = await installerCaches(root);
  const proxies = Object.fromEntries(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
  const { scopeEnv, berryScopes } = berryScopesOf(scopes, lines);
  return {
    berryScopes,
    // Berry ignores .npmrc: it takes the server and token from its own variables.
    env: (home, nodePath, berry = false) => ({ ...windowsChildEnv(), USERPROFILE: home, PATH: [path.dirname(nodePath), process.env.PATH ?? ''].join(path.delimiter), HOME: home, HUSKY: '0', CI: 'true',
      npm_config_audit: 'false', npm_config_fund: 'false', npm_config_prefer_offline: 'true', YARN_ENABLE_TELEMETRY: '0', YARN_NPM_REGISTRY_SERVER: registryUrl,
      ...(token ? { YARN_NPM_AUTH_TOKEN: token } : {}), ...caches, ...scopeEnv, ...(corporateCaFile ? { NODE_EXTRA_CA_CERTS: corporateCaFile } : {}), ...yarnTls(berry), ...tlsEnv, ...proxies }),
    withNpmrc: async (dir, run) => {
      const npmrc = await open(path.join(dir, '.npmrc'), 'wx', 0o600);
      try { await npmrc.writeFile(lines.join('\n') + '\n'); } finally { await npmrc.close(); }
      try { return await run(); } finally { await rm(path.join(dir, '.npmrc'), { force: true }); }
    },
  };
}

/** yarn and pnpm are npm packages: installed once under dataDir with the project's Node and run as `node <bin>`; no global, no corepack. */
export async function packageManagerBin(name, version, berry, { node, root, config, signal }) {
  const packageName = name === 'yarn' && berry ? '@yarnpkg/cli-dist' : name;
  const final = await ownedPath(root, `runtimes/package-managers/${name}@${version}`);
  const entry = async () => {
    const manifest = JSON.parse(await readFile(path.join(final, 'node_modules', packageName, 'package.json'), 'utf8'));
    return path.join(final, 'node_modules', packageName, typeof manifest.bin === 'string' ? manifest.bin : manifest.bin[name]);
  };
  if (await access(path.join(final, '.complete')).then(() => true, () => false)) return entry();
  const temp = await ownedPath(root, `runtimes/package-managers/${name}@${version}.tmp-${randomUUID()}`);
  await mkdir(temp, { recursive: true, mode: 0o700 });
  try {
    await writeFile(path.join(temp, 'package.json'), '{"private":true}', { flag: 'wx', mode: 0o600 });
    await config.withNpmrc(temp, () => runInstaller(node.nodePath, [node.npmCliPath, 'install', '--ignore-scripts', '--no-save', `${packageName}@${version}`],
      { cwd: temp, env: config.env(temp, node.nodePath), signal }));
    const marker = await open(path.join(temp, '.complete'), 'wx', 0o600); await marker.close();
    await rm(final, { recursive: true, force: true });
    // Another Runner process may have finished the same version first: its complete copy is as good as ours.
    await rename(temp, final).catch(async error => { if (!await access(path.join(final, '.complete')).then(() => true, () => false)) throw error; });
  } finally { await rm(temp, { recursive: true, force: true }); }
  return entry();
}
