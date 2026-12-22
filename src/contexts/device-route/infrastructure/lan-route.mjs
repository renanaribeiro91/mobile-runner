// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const TUNNEL = /^(?:utun|ppp|ipsec|tun|tap|wg)\d*/;

/** Interface name from `route -n get` (macOS) or `ip route get` (Linux) output. */
export function routeInterface(text) {
  return text.match(/^\s*interface:\s*(\S+)/m)?.[1] ?? text.match(/\bdev\s+(\S+)/)?.[1] ?? null;
}

/** True when traffic to the address leaves through a VPN tunnel instead of the local network; `null` when the probe could not answer (error or timeout): unknown is not "not via tunnel". */
export async function lanRouteViaTunnel(address, { run = defaultRun, platform = process.platform } = {}) {
  // Windows has neither /sbin/ip nor route -n get: with no probe to ask, the route is taken as local rather than reported as unknown forever.
  if (!address || platform === 'win32') return false;
  try { return TUNNEL.test(routeInterface(await run(address)) ?? ''); } catch { return null; }
}

async function defaultRun(address) {
  const v6 = address.includes(':');
  const [file, args] = process.platform === 'darwin'
    ? ['/sbin/route', ['-n', 'get', ...(v6 ? ['-inet6'] : []), address]]
    : ['/sbin/ip', [...(v6 ? ['-6'] : []), 'route', 'get', address]];
  return (await exec(file, args, { timeout: 3000, maxBuffer: 64 * 1024 })).stdout;
}

/** Global or ULA IPv6 addresses of one interface that last (not temporary, not deprecated), from `ifconfig` or `ip -6 addr` output. */
export function stableIpv6(text) {
  const found = [];
  for (const line of text.split('\n')) {
    const match = line.match(/inet6\s+([0-9a-f:]+)(?:%\S+)?(?:\/\d+|\s+prefixlen\s+\d+)(.*)$/i);
    if (!match || /^fe80:/i.test(match[1]) || /^::1$/.test(match[1])) continue;
    if (/temporary|deprecated|tentative/i.test(match[2])) continue;
    if (/^[23][0-9a-f]{3}:|^f[cd][0-9a-f]{2}:/i.test(match[1])) found.push(match[1]);
  }
  return found;
}

/** `null` when the interface could not be read: no answer is not the same as no address. */
export async function interfaceIpv6(name, { run = defaultIpv6 } = {}) {
  try { return stableIpv6(await run(name)); } catch { return null; }
}

async function defaultIpv6(name) {
  const [file, args] = process.platform === 'darwin' ? ['/sbin/ifconfig', [name]] : ['/sbin/ip', ['-6', 'addr', 'show', 'dev', name]];
  return (await exec(file, args, { timeout: 3000, maxBuffer: 64 * 1024 })).stdout;
}
