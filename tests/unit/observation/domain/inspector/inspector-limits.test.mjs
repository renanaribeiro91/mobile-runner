import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectorLimits } from '../../../../../src/contexts/observation/domain/inspector/inspector-text.mjs';
import { NO_SQLITE } from '../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';

test('o que um modo não lê é dito antes de abrir a aba; o iPhone e o Simulador já medem o desempenho e listam os cookies pelo Web Inspector, sem limite fixo', () => {
  assert.deepEqual(inspectorLimits('ios'), {});
  assert.deepEqual(inspectorLimits('web'), { sqlite: NO_SQLITE });
  assert.deepEqual(inspectorLimits('android'), {});
  assert.deepEqual(inspectorLimits(undefined), {});
});
