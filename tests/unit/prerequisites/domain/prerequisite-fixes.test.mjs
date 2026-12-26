import assert from 'node:assert/strict';
import test from 'node:test';
import { macFix } from '../../../../src/contexts/prerequisites/domain/prerequisite-fixes.mjs';

test('o que o Runner resolve igual em todo sistema diz o que fazer também no Windows e no Linux, sem mandar a pessoa para a tela em que ela já está', () => {
  for (const id of ['sdk', 'sdk-tools', 'node', 'registry', 'corporate-ca', 'disk']) for (const system of ['win32', 'linux']) {
    assert.doesNotMatch(macFix(id)[system], /^Abra Ajustes/, `${id} em ${system}`);
    assert.equal(macFix(id)[system], macFix(id).darwin, `${id} em ${system}`);
  }
  assert.match(macFix('sdk-tools').linux, /Atualizar/);
});
