import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { FALLBACK_REGISTRY_URL, TLS_CHAIN_ERRORS } from './registry.constants.mjs';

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
