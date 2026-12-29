import assert from 'node:assert/strict';
import test from 'node:test';
import { studioVersion } from '../../../../src/contexts/prerequisites/domain/tool-versions.mjs';
import { isNewer } from '../../../../src/shared/domain/values/order/version-order.mjs';

test('uma versão é mais nova número a número, não letra a letra', () => {
  for (const [candidate, current] of [['27.3', '26.5'], ['37.0.10', '37.0.9'], ['20', '12'], ['1.0.1', '1.0']]) {
    assert.equal(isNewer(candidate, current), true, `${candidate} > ${current}`);
    assert.equal(isNewer(current, candidate), false, `${current} < ${candidate}`);
  }
  assert.equal(isNewer('27.0', '27'), false);
});

test('o Android Studio aparece com a versão que o Google divulga, tirada do número de compilação', () => {
  assert.equal(studioVersion('262.10968.63.2623.17261753'), '2026.2.3');
  assert.equal(studioVersion('AI-262.10968.63.2623.17261753'), '2026.2.3');
  assert.equal(studioVersion('outra coisa'), null);
});
