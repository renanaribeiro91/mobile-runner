import test from 'node:test';
import assert from 'node:assert/strict';
import { findSensitive } from '../../../../../../scripts/videos/lib/privacy/privacy.mjs';

const kinds = text => findSensitive(text).map(item => item.kind);

test('detecta caminhos absolutos de macOS, Linux e Windows', () => {
  for (const text of ['/Users/maria/projeto', 'em /private/var/folders/ab/T/x', 'pasta /tmp/mr-video-1', '/home/ana/app', 'C:\\Users\\ana\\app'])
    assert.deepEqual(kinds(text), ['path'], text);
});
test('detecta segredos e endereços de rede privada', () => {
  assert.deepEqual(kinds('//reg/:_authToken=abc123def'), ['secret']);
  assert.deepEqual(kinds('Authorization: Bearer abcdefghijklmnop1234'), ['secret']);
  assert.deepEqual(kinds('http://192.168.0.12:8100'), ['network']);
  assert.deepEqual(kinds('http://10.1.2.3/'), ['network']);
});
test('não acusa textos comuns da interface', () => {
  for (const text of ['Verificar de novo', '3 de 7 prontos', 'Se o seu ~/.npmrc já tem o token', 'http://127.0.0.1:4200', 'Caminho para verificar se o servidor está pronto', 'ionic-team/photo-gallery-capacitor-ng'])
    assert.deepEqual(kinds(text), [], text);
});
test('literais extras (HOME real) são detectados', () => {
  assert.deepEqual(findSensitive('pasta renan-secreta aberta', ['renan-secreta']).map(item => item.kind), ['literal']);
});
