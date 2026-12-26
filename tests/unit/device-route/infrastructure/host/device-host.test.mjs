import test from 'node:test';
import assert from 'node:assert/strict';
import { ipv6Name, ipv6NameResolves, dnsServersOf } from '../../../../../src/contexts/device-route/infrastructure/host/ipv6-name.mjs';
import { chooseDeviceHost, hostKey } from '../../../../../src/contexts/device-route/infrastructure/host/device-host.mjs';
import { watchDeviceHost } from '../../../../../src/contexts/device-route/infrastructure/host/watch-device-host.mjs';
import { neighbourOf } from '../../../../../src/contexts/device-route/infrastructure/host/neighbour-address.mjs';
import { IOS_REVERSE } from '../../../../../src/contexts/device-route/infrastructure/host/device-host.constants.mjs';

const v4 = address => ({ family: 'IPv4', internal: false, address });
const interfaces = { lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], utun4: [v4('10.20.30.40')], en0: [v4('192.168.0.5')] };
const ipv6 = async name => name === 'en0' ? ['2804:14d:5c20:5e88:1:2:3:4'] : [];
const choose = (options = {}) => chooseDeviceHost({ interfaces, ipv6, tunnel: async () => false, ...options });

test('Android por cabo usa adb reverse, mesmo com a rede capturada pela VPN', async () => {
  assert.deepEqual(await choose({ usb: true, tunnel: async () => true }), { kind: 'adb-reverse', host: '127.0.0.1', bind: '127.0.0.1' });
});

test('usa o IPv4 da rede local quando a rota fica na interface física, ignorando a interface da VPN', async () => {
  assert.deepEqual(await choose(), { kind: 'ipv4', host: '192.168.0.5', bind: '192.168.0.5', iface: 'en0' });
});

test('com o IPv4 desviado para o túnel, usa o IPv6 estável da mesma interface', async () => {
  const seen = [];
  // A rota do próprio Mac é sempre lo0: o que se pergunta é a de um vizinho na mesma rede.
  const choice = await choose({ tunnel: async address => { seen.push(address); return address === '192.168.0.1'; } });
  assert.deepEqual(choice, { kind: 'ipv6', host: '2804-14d-5c20-5e88-1-2-3-4.sslip.io', address: '2804:14d:5c20:5e88:1:2:3:4', bind: '2804:14d:5c20:5e88:1:2:3:4', iface: 'en0', viaVpn: true });
  assert.deepEqual(seen, ['192.168.0.1', '2804:14d:5c20:5e88::1']);
});

test('sem IPv4 de rede local usa o IPv6 e não atribui isso à VPN', async () => {
  const choice = await choose({ interfaces: { lo0: interfaces.lo0, en0: [] } });
  assert.equal(choice.kind, 'ipv6');
  assert.equal(choice.viaVpn, false);
});

test('sem caminho que funcione, devolve none com o IPv4 só para rodar mesmo assim', async () => {
  assert.deepEqual(await choose({ tunnel: async () => true }), { kind: 'none', host: '192.168.0.5', bind: '::', iface: 'en0' });
  assert.equal((await choose({ interfaces: { lo0: interfaces.lo0 }, tunnel: async () => true })).host, null);
});

test('o endereço IPv6 escolhido entra no endpoint do aparelho e é aceito no server.url', async () => {
  const { endpointFor, isRunnerEndpointUrl } = await import('../../../../../src/shared/domain/network/network-endpoint.mjs');
  const { url } = endpointFor({ audience: 'physical-device', port: 14200, path: '/__share/t', lanAddress: ipv6Name('2804:14d::1') });
  assert.equal(url, 'http://2804-14d--1.sslip.io:14200/__share/t');
  assert.equal(isRunnerEndpointUrl(url.replace('/__share/t', '/')), true);
  assert.equal(isRunnerEndpointUrl('http://example.com:80/'), false);
});

test('o nome do IPv6 usa o formato do sslip.io, com e sem "::" comprimido', () => {
  assert.equal(ipv6Name('2804:14d:5c20:5e88:8a2:c128:5992:a512'), '2804-14d-5c20-5e88-8a2-c128-5992-a512.sslip.io');
  assert.equal(ipv6Name('2804:14D::1'), '2804-14d--1.sslip.io');
});

const dnsReport = `resolver #1
  nameserver[0] : 172.22.196.1
  flags    : Request A records

DNS configuration (for scoped queries)

resolver #1
  nameserver[0] : 2804:14d:1:0:181:213:132:2
  nameserver[1] : 181.213.132.2
  if_index : 14 (en0)
resolver #2
  nameserver[0] : 10.1.1.1
  if_index : 21 (utun4)
`;

test('o DNS que vale é o da interface do aparelho, nunca o da VPN', () => {
  assert.deepEqual(dnsServersOf(dnsReport, 'en0'), ['2804:14d:1:0:181:213:132:2', '181.213.132.2']);
  assert.deepEqual(dnsServersOf(dnsReport, 'en1'), []);
});

test('o nome do IPv6 só vale quando o DNS da rede do aparelho o traduz; sem certeza não afirma nada', async () => {
  const choice = { host: '2804-14d--1.sslip.io', address: '2804:14d::1', iface: 'en0' };
  const servers = async () => ['192.168.0.1'];
  const failing = code => async () => { throw Object.assign(new Error(), { code }); };
  assert.equal(await ipv6NameResolves(choice, { servers, resolve: async () => ['2804:14d::1'] }), true);
  assert.equal(await ipv6NameResolves(choice, { servers, resolve: failing('ENOTFOUND') }), false);
  assert.equal(await ipv6NameResolves(choice, { servers, resolve: failing('ENODATA') }), false);
  assert.equal(await ipv6NameResolves(choice, { servers, resolve: failing('ETIMEOUT') }), null);
  assert.equal(await ipv6NameResolves(choice, { servers, resolve: failing('ECONNREFUSED') }), null);
  assert.equal(await ipv6NameResolves(choice, { servers: async () => [], resolve: async () => assert.fail('sem servidor não pergunta') }), null);
  assert.equal(await ipv6NameResolves(choice, { servers: failing('EIO'), resolve: async () => ['x'] }), null);
});

const watch = (answers, options = {}) => {
  const events = [];
  const first = { kind: 'ipv6', host: 'a.sslip.io', bind: '2804:1::1' };
  const stop = watchDeviceHost({ current: first, pollMs: 5, choose: async () => answers.length > 1 ? answers.shift() : answers[0],
    onChange: (next, info) => { events.push(['change', next.host, info.wasLost]); }, onLost: () => { events.push(['lost']); }, ...options });
  return { events, stop, first };
};
const settleFor = ms => new Promise(resolve => setTimeout(resolve, ms));

test('rede que muda e se mantém: troca o endereço uma vez, depois de duas leituras iguais', async () => {
  const other = { kind: 'ipv6', host: 'b.sslip.io', bind: '2804:2::1' };
  const { events, stop } = watch([other]);
  await settleFor(80); stop();
  assert.deepEqual(events, [['change', 'b.sslip.io', false]]);
});

test('uma leitura diferente que logo volta ao normal não mexe em nada', async () => {
  const { events, stop, first } = watch([{ kind: 'ipv6', host: 'b.sslip.io', bind: 'x' }, first0(), first0()]);
  function first0() { return { kind: 'ipv6', host: 'a.sslip.io', bind: '2804:1::1' }; }
  await settleFor(80); stop();
  assert.deepEqual(events, []);
  assert.equal(hostKey(first), hostKey(first0()));
});

test('sem endereço avisa uma vez e, quando o endereço volta, ajusta de novo mesmo sendo o mesmo', async () => {
  const same = { kind: 'ipv6', host: 'a.sslip.io', bind: '2804:1::1' };
  const { events, stop } = watch([{ kind: 'none', host: null, bind: '::' }, { kind: 'none', host: null, bind: '::' }, same]);
  await settleFor(120); stop();
  assert.deepEqual(events, [['lost'], ['change', 'a.sslip.io', true]]);
});

test('ajuste que falha é tentado de novo até dar certo, esperando mais a cada falha seguida', async () => {
  const other = { kind: 'ipv4', host: '192.168.1.9', bind: '192.168.1.9' };
  const at = [];
  const { stop } = watch([other], { recheckMs: 1, onChange: async () => { at.push(Date.now()); if (at.length < 5) throw new Error('falhou'); } });
  for (let tries = 0; tries < 200 && at.length < 5; tries++) await settleFor(10);
  await settleFor(60); stop();
  assert.equal(at.length, 5);
  assert.ok(at[4] - at[3] > at[1] - at[0]);
});

test('sonda que não respondeu não vira escolha: IPv4 desviado para o túnel continua IPv6 mesmo quando a leitura falha', async () => {
  const choice = await choose({ tunnel: async address => address === '192.168.0.1' ? null : false });
  assert.equal(choice.kind, 'ipv4');
  assert.equal(choice.inconclusive, true);
  const noRead = await choose({ tunnel: async () => true, ipv6: async () => null });
  assert.equal(noRead.kind, 'none');
  assert.equal(noRead.inconclusive, true);
  assert.equal((await choose()).inconclusive, undefined);
});

test('a sonda alternando entre resposta e tempo esgotado não dispara troca nem perda', async () => {
  const truth = { kind: 'ipv6', host: 'a.sslip.io', bind: '2804:1::1' };
  let n = 0;
  const probe = async () => (n++ % 2 ? { kind: 'ipv4', host: '192.168.0.5', bind: '192.168.0.5', inconclusive: true } : truth);
  const { events, stop } = watch([], { choose: probe });
  await settleFor(150); stop();
  assert.deepEqual(events, []);
});

test('troca confirmada de novo antes de agir e nunca enquanto a sessão está ocupada', async () => {
  const other = { kind: 'ipv6', host: 'b.sslip.io', bind: '2804:2::1' };
  const original = { kind: 'ipv6', host: 'a.sslip.io', bind: '2804:1::1' };
  const answers = [other, other, original, original, original];
  const flaky = watch([], { choose: async () => answers.length > 1 ? answers.shift() : answers[0] });
  await settleFor(100); flaky.stop();
  assert.deepEqual(flaky.events, []);
  const busy = watch([other], { isBusy: () => true });
  await settleFor(80); busy.stop();
  assert.deepEqual(busy.events, []);
});

test('VPN que coloca a rede local no túnel (GlobalProtect, macOS): a rota é lida num vizinho da rede, e o iPhone físico vai pelo túnel reverso do agente', async () => {
  const interfaces = { en0: [{ family: 'IPv4', internal: false, address: '192.168.0.4', netmask: '255.255.255.0' }], utun4: [{ family: 'IPv4', internal: false, address: '10.8.0.2' }] };
  const asked = [];
  // `route -n get 192.168.0.4` (o próprio Mac) sempre diz lo0; só um vizinho mostra o utun4.
  const globalProtect = async address => { asked.push(address); return address !== '192.168.0.4'; };
  assert.deepEqual(await chooseDeviceHost({ interfaces, tunnel: globalProtect, ipv6: async () => [] }), { kind: 'none', host: '192.168.0.4', bind: '::', iface: 'en0' });
  assert.deepEqual(asked, ['192.168.0.1']);
  assert.deepEqual(await chooseDeviceHost({ interfaces, tunnel: globalProtect, ipv6: async () => [], reverse: async () => true }), IOS_REVERSE);
  // Com a rede local alcançando o Mac, nada é aberto no iPhone: o túnel do agente é a última saída.
  assert.equal((await chooseDeviceHost({ interfaces, tunnel: async () => false, ipv6: async () => [], reverse: async () => assert.fail('o automatizador não é exigência') })).kind, 'ipv4');
  // O agente não abriu (sem time de assinatura, aparelho bloqueado): sobra a rede local, julgada pela rota de verdade.
  assert.equal((await chooseDeviceHost({ interfaces, tunnel: async () => false, ipv6: async () => [], reverse: async () => { throw new Error('WDA_NO_SIGNING_TEAM'); } })).kind, 'ipv4');
  assert.equal(neighbourOf('192.168.0.1', '255.255.255.0'), '192.168.0.2');
  assert.equal(neighbourOf('2804:14c:1:2:aa::5'), '2804:14c:1:2::1');
});

test('com as interfaces iguais só reexamina a rede na checagem lenta; mudou a interface, examina na hora', async () => {
  const same = { kind: 'ipv6', host: 'a.sslip.io', bind: '2804:1::1' };
  let asked = 0, clock = 0, interfaces = { en0: [{ address: '10.0.0.2' }] };
  const stop = watchDeviceHost({ current: same, pollMs: 5, recheckMs: 1000, now: () => clock, interfaces: () => interfaces, choose: async () => { asked += 1; return same; }, onChange: () => {} });
  await settleFor(60);
  assert.equal(asked, 1);
  interfaces = { en0: [{ address: '10.0.0.9' }] };
  await settleFor(30);
  assert.equal(asked, 2);
  clock = 1000;
  await settleFor(30);
  stop();
  assert.equal(asked, 3);
});
