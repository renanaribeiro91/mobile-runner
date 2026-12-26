// @ts-check
import os from 'node:os';
import { lanInterface } from '../dns/endpoint-resolver.mjs';
import { interfaceIpv6, lanRouteViaTunnel } from '../lan/lan-route.mjs';
import { IOS_REVERSE } from './device-host.constants.mjs';
import { ipv6Name } from './ipv6-name.mjs';
import { neighbourOf } from './neighbour-address.mjs';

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
