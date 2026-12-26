import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bridgeStepsScript } from '../../../../../../src/contexts/observation/infrastructure/capture/page/steps/page-steps.mjs';

test('o evento de analytics do app sai da página com o objeto dentro; o que não é dado comum vai só com o nome', () => {
  const pushed = [];
  const { bridgeStep } = vm.runInNewContext(`${bridgeStepsScript}; ({ bridgeStep })`, { push: event => pushed.push(event) });
  const circular = { name: 'laco' }; circular.self = circular;
  const sent = { name: 'comprar', params: { valor: 10 } };
  bridgeStep('FirebaseAnalytics', 'logEvent', sent, Promise.resolve());
  bridgeStep('FirebaseAnalytics', 'logEvent', circular, Promise.resolve());
  sent.params.valor = 99;
  assert.deepEqual(JSON.parse(JSON.stringify(pushed)), [{ action: 'analytics', name: 'comprar', data: { name: 'comprar', params: { valor: 10 } }, kind: 'step' }, { action: 'analytics', name: 'laco', kind: 'step' }]);
});
