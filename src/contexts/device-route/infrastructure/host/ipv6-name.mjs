// @ts-check
import { Resolver } from 'node:dns/promises';
import { exec } from '../../../../shared/process/execution/child/child.mjs';

/**
 * A public DNS name that resolves to the IPv6 (sslip.io: colons become dashes). A CDN may refuse a literal IPv6 as the Origin
 * of a cross-origin request, and a name also keeps the iPhone off mDNS, which would ask for the Local Network permission.
 */
export const ipv6Name = address => `${address.toLowerCase().replace(/:/g, '-')}.sslip.io`;

/** The DNS servers macOS uses on one interface (`scutil --dns` output): the ones the device on that network is given too, unlike the VPN's. */
export function dnsServersOf(text, iface) {
  const found = [];
  for (const block of text.split(/^resolver #\d+/m)) {
    if (new RegExp(`if_index\\s*:\\s*\\d+\\s*\\(${iface}\\)`).test(block)) for (const match of block.matchAll(/nameserver\[\d+\]\s*:\s*(\S+)/g)) found.push(match[1]);
  }
  return [...new Set(found)];
}

const interfaceDns = async iface => dnsServersOf((await exec('/usr/sbin/scutil', ['--dns'], { timeout: 3000, maxBuffer: 1024 * 1024 })).stdout, iface);

async function resolveAt(host, servers) {
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  resolver.setServers(servers);
  return resolver.resolve6(host);
}

/**
 * Whether the DNS the device's network gives out translates the name back to an IPv6, asked of that interface's own servers (the Mac's default resolver
 * may be the VPN's). `null` when it cannot be told (no server known, no answer in time): only a definite "no such name" is `false`.
 */
export async function ipv6NameResolves(choice, { servers = interfaceDns, resolve = resolveAt } = {}) {
  try {
    const list = choice.iface ? await servers(choice.iface) : [];
    if (!list.length) return null;
    return (await resolve(choice.host, list)).length > 0;
  } catch (error) { return error?.code === 'ENOTFOUND' || error?.code === 'ENODATA' ? false : null; }
}
