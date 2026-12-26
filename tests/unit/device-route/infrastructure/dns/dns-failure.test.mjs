import test from 'node:test';
import assert from 'node:assert/strict';
import { dnsFailureWarning } from '../../../../../src/contexts/device-route/infrastructure/dns/dns-failure.mjs';

const failed = errorText => ({ kind: 'http', failed: true, url: 'https://carrinho.exemplo.com.br/5.2.1/remoteEntry.js', errorText });

test('nome não encontrado que existe publicamente gera aviso com efeito, causa e ação', async () => {
  const warning = await dnsFailureWarning(failed('Não foi possível encontrar um servidor com o nome de host especificado.'), async () => '2.16.169.15');
  assert.equal(warning.host, 'carrinho.exemplo.com.br');
  assert.match(warning.message, /2\.16\.169\.15/);
  assert.match(warning.message, /peça à TI/);
});
test('nome que também não existe publicamente não gera aviso', async () => {
  assert.equal(await dnsFailureWarning(failed('net::ERR_NAME_NOT_RESOLVED'), async () => undefined), null);
});
test('outras falhas e respostas boas não geram aviso', async () => {
  assert.equal(await dnsFailureWarning(failed('net::ERR_CONNECTION_REFUSED'), async () => '1.1.1.1'), null);
  assert.equal(await dnsFailureWarning({ kind: 'http', status: 200, url: 'https://a.com/' }, async () => '1.1.1.1'), null);
});

import { networkValidated } from '../../../../../src/contexts/devices/infrastructure/android/emulator/emulator-network.mjs';
test('rede do emulador: validada só quando as capacidades da rede padrão trazem VALIDATED', () => {
  const base = 'NetworkAgentInfo{network{100}  handle{1}  ni{MOBILE}\n  nc{[ Transports: CELLULAR Capabilities: INTERNET&NOT_RESTRICTED&TRUSTED';
  assert.equal(networkValidated(`${base}&NOT_VPN ]}`), false);
  assert.equal(networkValidated(`${base}&VALIDATED&NOT_VPN ]}`), true);
  assert.equal(networkValidated('NetworkOffer [ Score(Policies : IS_VALIDATED) Caps [ Capabilities: INTERNET ] ]'), false);
});
