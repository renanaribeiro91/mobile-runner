// @ts-check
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
