import test from 'node:test';
import assert from 'node:assert/strict';
import { diskItem, presentItem } from '../../../../../src/contexts/prerequisites/application/checks/doctor.mjs';
import { registryNetworkItem } from '../../../../../src/contexts/prerequisites/application/network/registry-item.mjs';

const registry = 'https://internal.example.test/npm/';
const ping = (status, code, extra = {}) => ({ url: registry, result: { status, code, ...extra } });

test('rede do projeto interpreta o registro npm e usa a VPN somente como pista', () => {
  assert.equal(registryNetworkItem({ pings: [], vpn: {} }), null);
  assert.match(registryNetworkItem({ pings: [ping('ok')], vpn: { running: false } }).message, /Acessível: internal.example.test/);

  const disconnected = registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE')], vpn: { running: false, tunnelDefaultRoute: false } });
  assert.equal(disconnected.status, 'warn');
  assert.match(disconnected.message, /não está acessível agora\. Se ele fica numa rede privada/, 'sem prova de que a VPN é a causa');
  assert.match(registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE', { httpStatus: '503' })], vpn: { running: true, tunnelDefaultRoute: true } }).message, /respondeu com erro \(503\)/);

  const tunnel = registryNetworkItem({ pings: [ping('blocked', 'REGISTRY_UNREACHABLE')], vpn: { running: true, tunnelDefaultRoute: true } });
  assert.match(tunnel.message, /não está acessível com a VPN ativa/);
  assert.match(tunnel.fix.darwin, /proxy do sistema/);
  assert.doesNotMatch(JSON.stringify(tunnel), /Ajustes/);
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
    assert.equal(item.message, `${host} não está acessível agora. Confira a conexão com a internet (e o proxy, se houver).`);
    assert.doesNotMatch(JSON.stringify(item), /VPN/);
  }
});

test('certificado não reconhecido diz qual certificado falta, se venceu, e que quem instala é a TI', () => {
  const pings = [ping('blocked', 'REGISTRY_UNREACHABLE', { tlsChainError: 'UNABLE_TO_GET_ISSUER_CERT' })], vpn = { running: true, tunnelDefaultRoute: true };
  const unknown = registryNetworkItem({ pings, vpn });
  assert.equal(unknown.id, 'corporate-ca');
  assert.equal(unknown.status, 'warn');
  assert.equal(unknown.message, 'internal.example.test usa um certificado que este computador não reconhece.');
  assert.match(unknown.fix.win32, /Instale neste computador o certificado usado por esse servidor/);
  const missing = registryNetworkItem({ pings, vpn, authority: { name: 'Empresa CA' } });
  assert.equal(missing.message, 'internal.example.test usa um certificado emitido por “Empresa CA”, que este computador não reconhece.');
  assert.equal(missing.fix.darwin, 'Instale o certificado “Empresa CA” neste computador (numa empresa, quem fornece é a TI) e verifique de novo.');
  if (process.platform === 'darwin') assert.equal(presentItem(missing).action, missing.fix.darwin, 'a tela mostra o nome do certificado, não a frase geral');
  const expired = registryNetworkItem({ pings, vpn, authority: { name: 'Empresa CA', expiredAt: '2026-12-13T21:53:46.000Z' } });
  assert.equal(expired.message, 'internal.example.test usa um certificado emitido por “Empresa CA”, que este computador não reconhece: a cópia instalada venceu em 13/12/2026.');
  assert.doesNotMatch(JSON.stringify([unknown, missing, expired]), /Ajustes|arquivo/);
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
