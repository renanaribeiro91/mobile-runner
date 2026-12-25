import test from 'node:test';
import assert from 'node:assert/strict';
import { nextPollDelay } from '../../../../../src/shared/domain/timing/poll-backoff.mjs';
import { POLL_BASE_MS, POLL_MAX_MS } from '../../../../../src/shared/domain/timing/poll-backoff.constants.mjs';
import { inspectorProblemKind } from '../../../../../src/contexts/observation/domain/inspector/inspector-text.mjs';
import { INSPECTOR_TABS } from '../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';
import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';

test('o poll recua a cada falha até 30 s e volta a 2 s ao responder', () => {
  let delay = POLL_BASE_MS;
  const seen = [];
  for (let attempt = 0; attempt < 6; attempt += 1) { delay = nextPollDelay(delay, false); seen.push(delay); }
  assert.deepEqual(seen, [4000, 8000, 16000, 30000, 30000, 30000]);
  assert.equal(nextPollDelay(POLL_MAX_MS, true), POLL_BASE_MS);
});

test('indisponível e falha são estados diferentes para todo código do inspetor', () => {
  const cases = [['INSPECTOR_UNAVAILABLE', 'unavailable'], ['INSPECTOR_FAILED', 'failed'], ['SESSION_NOT_LIVE', 'failed'], ['CORE_FAILURE', 'failed'], ['ARGUMENT_INVALID', 'failed']];
  for (const [code, kind] of cases) assert.equal(inspectorProblemKind(code), kind, code);
  assert.ok(errorMessages.INSPECTOR_UNAVAILABLE && errorMessages.INSPECTOR_FAILED);
  assert.doesNotMatch(errorMessages.INSPECTOR_UNAVAILABLE, /iPhone|Safari/, 'a mesma frase vale para toda plataforma');
});

test('cada aba do inspetor tem título próprio nos dois estados', () => {
  const titles = Object.values(INSPECTOR_TABS).flatMap(tab => [tab.label, tab.unavailable, tab.failed]);
  assert.equal(new Set(titles).size, titles.length);
});
