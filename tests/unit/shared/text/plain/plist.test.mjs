import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBinary, encodeBinary } from '../../../../../src/shared/text/plain/plist.mjs';

test('texto, dados e lista de qualquer tamanho voltam iguais, também acima de 64 KB', () => {
  for (const length of [14, 15, 255, 256, 65535, 65536, 200_000]) {
    const sent = { text: 'a'.repeat(length), accents: 'ã'.repeat(length), data: Buffer.alloc(length, 7) };
    assert.deepEqual(decodeBinary(encodeBinary(sent)), sent, `tamanho ${length}`);
  }
  const list = Array.from({ length: 70_000 }, (_, index) => index);
  assert.deepEqual(decodeBinary(encodeBinary({ list })), { list });
});
