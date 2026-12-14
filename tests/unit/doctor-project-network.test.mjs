import test from 'node:test';
import assert from 'node:assert/strict';
import { diskItem, registryNetworkItem } from '../../src/application/doctor.mjs';

const registry = 'https://internal.example.test/npm/';
const ping = (status, code, extra = {}) => ({ url: registry, result: { status, code, ...extra } });

test('rede do projeto interpreta o registro npm e usa a VPN somente como pista', () => {
  assert.equal(registryNetworkItem({ pings: [], vpn: {} }), null);
  assert.match(registryNetworkItem({ pings: [ping('ok')], vpn: { running: false } }).message, /Acessível: internal.example.test/);

  const disconnected = registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE')], vpn: { running: false, tunnelDefaultRoute: false } });
  assert.equal(disconnected.status, 'warn');
  assert.match(disconnected.message, /VPN pode estar desconectada/);
  assert.match(disconnected.fix.darwin, /Conecte a VPN/);

  const tunnel = registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE')], vpn: { running: true, tunnelDefaultRoute: true } });
  assert.match(tunnel.message, /proxy e o certificado da empresa/);
  assert.doesNotMatch(tunnel.fix.darwin, /Conecte a VPN/);

  const unknown = registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE')], vpn: { running: null, tunnelDefaultRoute: null } });
  assert.match(unknown.fix.darwin, /Conecte-se à rede privada/);
  assert.match(unknown.message, /Se ele fica numa rede privada \(da empresa, por VPN\), conecte-se a ela; senão confira a internet\./);

  assert.match(registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_AUTH_MISSING')], vpn: { running: false } }).message, /exige autenticação/);
  assert.match(registryNetworkItem({ pings: [ping('blocked', 'PROBE_UNAVAILABLE')], vpn: { running: false } }).message, /Não foi possível verificar/);
});

test('registro público que não responde é problema de internet ou proxy: a VPN não é mencionada, com ou sem túnel', () => {
  for (const host of ['registry.npmjs.org', 'registry.yarnpkg.com', 'registry.npmmirror.com']) for (const vpn of [{ running: false, tunnelDefaultRoute: false }, { running: null, tunnelDefaultRoute: null }]) {
    const item = registryNetworkItem({ pings: [{ url: `https://${host}/`, result: { status: 'blocked', code: 'REGISTRY_UNREACHABLE' } }], vpn });
    assert.equal(item.message, `Sem resposta de ${host}. Confira a conexão com a internet (e o proxy, se houver).`);
    assert.doesNotMatch(JSON.stringify(item), /VPN/);
  }
});

test('certificado não reconhecido vira o item do certificado, que leva ao campo em Ajustes', () => {
  const item = registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE', { tlsChainError: 'UNABLE_TO_GET_ISSUER_CERT' })], vpn: { running: true, tunnelDefaultRoute: true } });
  assert.equal(item.id, 'corporate-ca');
  assert.equal(item.status, 'warn');
  assert.match(item.message, /certificado que este computador não reconhece/);
  assert.match(item.fix.win32, /certificado da empresa/);
});

test('rede e disco do doutor: nome do produto, "o que é" com o host real e um limite de disco só, igual ao do plano', () => {
  const ok = registryNetworkItem({ pings: [ping('ok')], vpn: {} });
  assert.equal(ok.what, 'O Runner baixa as dependências do projeto do registro npm configurado (internal.example.test).');
  for (const status of ['REGISTRY_UNREACHABLE', 'REGISTRY_AUTH_MISSING', 'PROBE_UNAVAILABLE']) {
    const item = registryNetworkItem({ pings: [ping('blocked', status)], vpn: { running: false } });
    assert.doesNotMatch(JSON.stringify(item), /servidor de pacotes/i);
  }
  const GIB = 1024 ** 3;
  assert.deepEqual([diskItem(12 * GIB).status, diskItem(12 * GIB).message], ['warn', '12 GB livres; recomendado 15 GB. Em Ajustes, Liberar espaço remove o que pode ser refeito.']);
  assert.deepEqual([diskItem(20 * GIB).status, diskItem(20 * GIB).message], ['ok', '20 GB livres.']);
  assert.equal(diskItem(2 * GIB).status, 'missing');
  assert.doesNotMatch(diskItem(12 * GIB).fix.darwin, /10 GB/);
});
