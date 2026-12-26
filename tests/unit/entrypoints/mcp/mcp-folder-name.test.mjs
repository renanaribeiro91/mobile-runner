import test from 'node:test';
import assert from 'node:assert/strict';
import { asChoice } from '../../../../src/entrypoints/mcp/request/projects/projects.mjs';

test('a pasta do projeto aparece pelo nome, no Mac, no Linux e no Windows', () => {
  const folder = checkoutPath => asChoice({ id: 'loja', checkoutPath }).folder;
  assert.equal(folder('/w/acme-loja'), 'acme-loja');
  assert.equal(folder('C:\\Users\\ana\\acme-loja'), 'acme-loja');
  assert.equal(folder(undefined), undefined);
});
