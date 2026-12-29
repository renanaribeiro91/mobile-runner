import test from 'node:test';
import assert from 'node:assert/strict';
import { computerAddress, deviceAddress } from '../../../../src/contexts/device-route/domain/shown-address.mjs';

const server = 'http://localhost:4200', phone = 'http://2001-db8--5.sslip.io:14200';

test('a pessoa vê o endereço do projeto, por onde quer que o aparelho chegue ao computador', () => {
  for (const origin of [phone, 'http://192.168.0.12:14200', 'http://127.0.0.1:14200', server]) assert.equal(computerAddress(`${origin}/home/inicio?a=1#b`, server), `${server}/home/inicio?a=1#b`);
  assert.equal(computerAddress(`${phone}/home`, 'http://127.0.0.1:4200'), `${server}/home`);
});

test('endereço de fora, do app empacotado ou sem servidor fica como é', () => {
  for (const url of ['https://exemplo.com.br/login', 'capacitor://localhost/home', null]) assert.equal(computerAddress(url, server), url);
  assert.equal(computerAddress(`${phone}/home`, undefined), `${phone}/home`);
});

test('o endereço do projeto que a pessoa digita vai para o aparelho pelo caminho dele; outro vai como foi digitado', () => {
  assert.equal(deviceAddress(' http://localhost:4200/conta?x=1 ', server, `${phone}/home`), `${phone}/conta?x=1`);
  assert.equal(deviceAddress('http://127.0.0.1:4200/conta', server, `${phone}/home`), `${phone}/conta`);
  for (const typed of ['https://exemplo.com.br/', 'meuapp://conta', undefined]) assert.equal(deviceAddress(typed, server, `${phone}/home`), typed);
  assert.equal(deviceAddress(`${server}/conta`, server, null), `${server}/conta`);
});
