import test from 'node:test';
import assert from 'node:assert/strict';
import { lanRouteViaTunnel, routeInterface, stableIpv6 } from '../../../../../src/contexts/device-route/infrastructure/lan/lan-route.mjs';

const macRoute = name => `   route to: 192.168.0.5\ndestination: 192.168.0.0\n  interface: ${name}\n      flags: <UP,DONE>\n`;

test('lê a interface da rota no macOS e no Linux', () => {
  assert.equal(routeInterface(macRoute('en0')), 'en0');
  assert.equal(routeInterface('192.168.0.5 via 10.0.0.1 dev utun3 src 10.0.0.2'), 'utun3');
  assert.equal(routeInterface('sem rota'), null);
});

test('avisa só quando a rota da rede local sai por túnel', async () => {
  assert.equal(await lanRouteViaTunnel('192.168.0.5', { run: async () => macRoute('utun4') }), true);
  assert.equal(await lanRouteViaTunnel('192.168.0.5', { run: async () => macRoute('ipsec0') }), true);
  assert.equal(await lanRouteViaTunnel('192.168.0.5', { run: async () => macRoute('en0') }), false);
  assert.equal(await lanRouteViaTunnel('192.168.0.5', { run: async () => { throw new Error('sem route'); } }), null);
  assert.equal(await lanRouteViaTunnel(null, { run: async () => macRoute('utun4') }), false);
});

test('IPv6 estável: global ou ULA, sem temporário, deprecated nem link-local (ifconfig e ip)', () => {
  const mac = `en0: flags=8863<UP>
\tinet6 fe80::1c%en0 prefixlen 64 secured scopeid 0xb
\tinet 192.168.0.5 netmask 0xffffff00
\tinet6 2804:14d:5c20:5e88:1c2:3a4:5b6:a512 prefixlen 64 autoconf secured
\tinet6 2804:14d:5c20:5e88:aaaa:bbbb:cccc:dddd prefixlen 64 autoconf temporary
\tinet6 2804:14d:5c20:5e88:9:9:9:9 prefixlen 64 deprecated autoconf
`;
  assert.deepEqual(stableIpv6(mac), ['2804:14d:5c20:5e88:1c2:3a4:5b6:a512']);
  assert.deepEqual(stableIpv6('    inet6 fd12:3456::7/64 scope global dynamic\n    inet6 2001:db8::2/64 scope global temporary dynamic\n'), ['fd12:3456::7']);
});

test('Windows: não sonda a rota (não há /sbin/ip) e responde que não passa por túnel', async () => {
  let probed = false;
  assert.equal(await lanRouteViaTunnel('192.168.0.5', { platform: 'win32', run: async () => { probed = true; return ''; } }), false);
  assert.equal(probed, false);
});
