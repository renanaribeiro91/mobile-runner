import { mkdir, open, rm } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { readUserNpmrc, registryTlsEnv } from '../registry/registry.mjs';
import { INSTALLER_CACHES } from './dependency-installer.constants.mjs';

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
