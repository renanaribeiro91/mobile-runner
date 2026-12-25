// @ts-check
import os from 'node:os';
import { Resolver } from 'node:dns/promises';
import { exec } from '../../../../shared/process/execution/child.mjs';
import { lanInterface } from '../dns/endpoint-resolver.mjs';
import { interfaceIpv6, lanRouteViaTunnel } from '../lan/lan-route.mjs';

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

const toInt = address => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0) >>> 0;
const toIpv4 = value => [24, 16, 8, 0].map(shift => (value >>> shift) & 255).join('.');
const groups = address => { const [head, tail = ''] = address.split('::'); const left = head ? head.split(':') : [], right = tail ? tail.split(':') : []; return [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]; };

/**
 * Another address on the same network as one of this Mac's: the route to the Mac's own address is always loopback (`lo0`), so only a neighbour
 * shows where a VPN sends the local network (`route -n get 192.168.0.20` names `utun4` under GlobalProtect).
 * @param {string} address @param {string} [netmask] IPv4 mask; an IPv6 is taken as a /64
 */
export function neighbourOf(address, netmask) {
  if (address.includes(':')) {
    const prefix = groups(address).slice(0, 4).join(':');
    return `${prefix}::${address.endsWith('::1') ? 2 : 1}`;
  }
  const mask = netmask ? toInt(netmask) : 0xffffff00;
  const base = (toInt(address) & mask) >>> 0;
  const first = (base + 1) >>> 0;
  return toIpv4(first === toInt(address) ? first + 1 : first);
}

/** The route of a physical iPhone through the relay in the Runner's agent on it: the app opens 127.0.0.1 of the phone, the Mac opened every connection. */
export const IOS_REVERSE = Object.freeze({ kind: 'ios-reverse', host: '127.0.0.1', bind: '127.0.0.1' });

/**
 * How a physical device reaches this machine, in order: adb reverse (USB or wireless debugging), the LAN IPv4 when its route stays on the physical interface,
 * a stable IPv6 of that same interface (what is left while a VPN captures the IPv4), the relay in the iPhone's agent (`reverse()`), and only then nothing.
 * The relay is the last one because it opens the automator on the phone, which running an app must not require.
 * `host` is the value that goes into URLs; `bind` is the one address the Runner's route listens on (never every interface).
 * `inconclusive` marks a choice taken while a probe could not answer (timeout, error): a best guess that must not trigger a change.
 * The LAN is judged by the system's route on every platform, macOS included: a VPN such as GlobalProtect routes the local subnet into its tunnel
 * (`route -n get <LAN host>` names a utun) and then no connection from the device arrives here, whatever interface it came in on (proved on an iPhone).
 */
export async function chooseDeviceHost({ usb = false, reverse = async () => false, interfaces = os.networkInterfaces(), tunnel = lanRouteViaTunnel, ipv6 = interfaceIpv6 } = {}) {
  if (usb) return { kind: 'adb-reverse', host: '127.0.0.1', bind: '127.0.0.1' };
  const lan = lanInterface(interfaces);
  let inconclusive = false;
  const viaTunnel = async address => { const answer = await tunnel(address); if (answer === null) inconclusive = true; return answer; };
  const flag = choice => inconclusive ? { ...choice, inconclusive } : choice;
  if (lan && !(await viaTunnel(neighbourOf(lan.address, lan.netmask)))) return flag({ kind: 'ipv4', host: lan.address, bind: lan.address, iface: lan.name });
  const wanted = lan?.name ?? Object.keys(interfaces).find(name => name.startsWith('en'));
  if (wanted) {
    const addresses = await ipv6(wanted);
    if (addresses === null) inconclusive = true;
    for (const address of addresses ?? []) if (!(await viaTunnel(neighbourOf(address)))) return flag({ kind: 'ipv6', host: ipv6Name(address), address, bind: address, iface: wanted, viaVpn: Boolean(lan) });
  }
  if (await reverse().catch(() => false)) return IOS_REVERSE;
  return flag({ kind: 'none', host: lan?.address ?? null, bind: '::', iface: lan?.name });
}

export const hostDescription = choice => choice.kind === 'adb-reverse' ? 'o canal do adb (adb reverse)' : choice.kind === 'ios-reverse' ? 'o túnel do automatizador do iPhone (127.0.0.1 no aparelho, aberto pelo Mac pelo cabo ou Wi-Fi)' : choice.kind === 'ipv6' ? `${choice.host} (IPv6 ${choice.address})` : choice.host;

/** What identifies where a device reaches this Mac: a different value means the address baked into the app is no longer the right one. */
export const hostKey = choice => `${choice.kind}|${choice.host}|${choice.bind}`;

/**
 * Watches the network while a session runs: `onLost` once when no address the device can reach exists any more, and `onChange(next)` when a different one
 * has held for `stableTicks` checks in a row (or the same one returns after a loss) and is confirmed once more right before acting. A failed `onChange` is tried
 * again for as long as the session runs, waiting longer after each failure in a row (up to `maxRetryMs`), or at once when the interfaces change. Inconclusive readings and ticks while `isBusy()` are skipped: neither is evidence about the network.
 * While the interfaces are the same and the last check was steady, the probes run only every `recheckMs` (a VPN can connect or disconnect without an interface changing: 15 s is how long such a change waits at most).
 */
export function watchDeviceHost({ choose, current, onChange, onLost = () => {}, isBusy = () => false, pollMs = 5000, stableTicks = 2, interfaces = os.networkInterfaces, recheckMs = 15000, maxRetryMs = 300000, now = Date.now }) {
  let deployed = hostKey(current), pending = null, count = 0, lost = false, stopped = false, timer, fingerprint, checkedAt = 0, failures = 0, retryAt = 0;
  const tick = async () => {
    const seen = JSON.stringify(interfaces());
    const steady = !pending && !lost && seen === fingerprint && now() - checkedAt < recheckMs;
    if (seen !== fingerprint) retryAt = 0;
    const resting = now() < retryAt;
    const read = isBusy() || steady || resting ? null : await choose().catch(() => null);
    if (!steady && !resting && !isBusy()) { fingerprint = seen; checkedAt = read && !read.inconclusive ? now() : 0; }
    const next = read?.inconclusive ? null : read;
    if (stopped) return;
    if (next?.kind === 'none') { if (!lost) { lost = true; await onLost(); } }
    else if (next) {
      const key = hostKey(next);
      if (key === deployed && !lost) { pending = null; count = 0; }
      else {
        count = key === pending ? count + 1 : 1; pending = key;
        if (count >= stableTicks) {
          const again = await choose().catch(() => null);
          if (stopped) return;
          if (again?.inconclusive || !again || hostKey(again) !== key || isBusy()) { pending = null; count = 0; }
          else {
            const wasLost = lost; deployed = key; pending = null; count = 0; lost = false;
            // `false` says the app did not reach the new address: it counts as lost, so the same address is tried again.
            if (await Promise.resolve(onChange(next, { wasLost })).catch(() => false) !== false) failures = 0;
            else { lost = true; retryAt = now() + Math.min(pollMs * 2 ** failures++, maxRetryMs); }
          }
        }
      }
    }
    if (!stopped) timer = setTimeout(() => void tick().catch(() => {}), pollMs).unref();
  };
  timer = setTimeout(() => void tick().catch(() => {}), pollMs).unref();
  return () => { stopped = true; clearTimeout(timer); };
}
