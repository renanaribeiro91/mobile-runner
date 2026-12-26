import test from 'node:test';
import assert from 'node:assert/strict';
import { transition } from '../../../../../src/contexts/sessions/domain/run/run-session.mjs';

test('ciclo da sessão distingue processo vivo, aplicação pronta e invalidação do plano', () => {
  for (const [from, to] of [
    ['DRAFT', 'CHECKING'], ['CHECKING', 'BLOCKED'], ['CHECKING', 'READY'],
    ['BLOCKED', 'DRAFT'], ['BLOCKED', 'CHECKING'], ['READY', 'DRAFT'], ['READY', 'STARTING'],
    ['STARTING', 'RUNNING'], ['STARTING', 'FAILED'], ['STARTING', 'STOPPING'],
    ['RUNNING', 'APP_READY'], ['RUNNING', 'FAILED'], ['RUNNING', 'STOPPING'],
    ['APP_READY', 'FAILED'], ['APP_READY', 'STOPPING'], ['FAILED', 'STOPPING'], ['STOPPING', 'STOPPED'], ['STOPPING', 'STOP_FAILED'], ['STOP_FAILED', 'STOPPING'],
  ]) assert.equal(transition(from, to), to);
  for (const [from, to] of [['DRAFT', 'APP_READY'], ['READY', 'APP_READY'], ['STOPPED', 'RUNNING'], ['UNKNOWN', 'READY']]) {
    assert.throws(() => transition(from, to), { code: 'SESSION_TRANSITION_INVALID' });
  }
});
