// @ts-check
import { execFile } from '../process/child.mjs';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const PROXY_VARS = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'];
const LOOPBACK = ['localhost', '127.0.0.1', '::1'];

/** `scutil --proxy` → what Network settings (manual proxy or a PAC pushed by MDM) say. */
export function parseScutilProxy(text) {
  const dict = {}; const exceptions = [];
  let inExceptions = false;
  for (const line of text.split(/\r?\n/)) {
    const pair = line.match(/^\s*(\w+)\s*:\s*(.*?)\s*$/);
    if (inExceptions && /^\s*\}/.test(line)) { inExceptions = false; continue; }
    if (inExceptions) { if (pair) exceptions.push(pair[2]); continue; }
    if (!pair) continue;
    if (pair[1] === 'ExceptionsList') inExceptions = true; else dict[pair[1]] = pair[2];
  }
  const entry = prefix => {
    const port = Number(dict[`${prefix}Port`]);
    return dict[`${prefix}Enable`] === '1' && /^[\w.:-]{1,253}$/.test(dict[`${prefix}Proxy`] ?? '') && port >= 1 && port <= 65535
      ? { host: dict[`${prefix}Proxy`], port } : null;
  };
  return { https: entry('HTTPS'), http: entry('HTTP'), exceptions,
    pac: dict.ProxyAutoConfigEnable === '1' && dict.ProxyAutoConfigURLString ? dict.ProxyAutoConfigURLString : null };
}

/** Environment variables for the static proxy, or null when none is set. */
export function proxyEnvFrom(parsed) {
  if (!parsed.https && !parsed.http) return null;
  const url = ({ host, port }) => `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
  // macOS exceptions use `*.local`; NO_PROXY spells that `.local`.
  const noProxy = [...parsed.exceptions.map(item => item.replace(/^\*\./, '.')), ...LOOPBACK].join(',');
  return { ...(parsed.https ? { HTTPS_PROXY: url(parsed.https) } : {}), ...(parsed.http ? { HTTP_PROXY: url(parsed.http) } : {}), NO_PROXY: noProxy };
}

async function readScutil() {
  return (await exec('/usr/sbin/scutil', ['--proxy'], { timeout: 3000, maxBuffer: 256 * 1024 })).stdout;
}

let detection;
/**
 * Company proxies pushed by MDM live in the macOS Network settings, not in the environment. Without
 * proxy variables, copy them into process.env once so npm, Gradle's JVM options, downloads and the
 * registry check all see the same proxy. PAC scripts are reported, never evaluated.
 */
export function detectSystemProxy({ env = process.env, platform = process.platform, read = readScutil } = {}) {
  if (env === process.env && detection) return detection;
  const result = (async () => {
    const fromEnv = PROXY_VARS.map(name => env[name]).find(Boolean);
    if (fromEnv) return { source: 'env', proxy: hostOf(fromEnv), pac: null };
    if (platform !== 'darwin') return { source: 'none', proxy: null, pac: null };
    const parsed = parseScutilProxy(await read().catch(() => ''));
    const vars = proxyEnvFrom(parsed);
    if (vars) for (const [name, value] of Object.entries(vars)) if (!env[name]) env[name] = value;
    return { source: vars ? 'system' : 'none', proxy: vars ? hostOf(vars.HTTPS_PROXY ?? vars.HTTP_PROXY) : null, pac: parsed.pac };
  })();
  if (env === process.env) detection = result;
  return result;
}

// Host and port only: a proxy URL can carry credentials, which never reach logs or the UI.
function hostOf(value) {
  try { return new URL(value).host; } catch { return 'proxy configurado'; }
}

/** Whether the environment's proxy carries a user or password, which the Java tools are not given (they would not take it from here). */
export function proxyCredentialsIgnored(env) {
  return [env.HTTPS_PROXY ?? env.https_proxy, env.HTTP_PROXY ?? env.http_proxy].some(value => { try { const url = value ? new URL(value) : null; return Boolean(url?.username || url?.password); } catch { return false; } });
}

/** Java ignores HTTPS_PROXY; Gradle needs the same proxy as JVM properties. Credentials are left to the user's gradle.properties. */
export function javaProxyOptions(env) {
  const options = [];
  for (const [scheme, value] of [['https', env.HTTPS_PROXY ?? env.https_proxy], ['http', env.HTTP_PROXY ?? env.http_proxy]]) {
    let url; try { url = value ? new URL(value) : null; } catch { url = null; }
    if (!url || url.username || url.password) continue;
    options.push(`-D${scheme}.proxyHost=${url.hostname.replace(/^\[|\]$/g, '')}`, `-D${scheme}.proxyPort=${url.port || (url.protocol === 'https:' ? 443 : 80)}`);
  }
  const noProxy = env.NO_PROXY ?? env.no_proxy;
  // Java's nonProxyHosts takes `*.domain` globs; CIDR ranges have no equivalent.
  if (options.length && noProxy) options.push(`-Dhttp.nonProxyHosts=${noProxy.split(',').map(item => item.trim()).filter(item => item && !item.includes('/') && item !== '*')
    .map(item => item.startsWith('.') ? `*${item}` : item).join('|')}`);
  return options.join(' ');
}
