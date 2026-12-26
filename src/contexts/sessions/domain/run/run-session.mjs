// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';

const transitions = Object.freeze({
  DRAFT: ['CHECKING'],
  CHECKING: ['DRAFT', 'BLOCKED', 'READY'],
  BLOCKED: ['DRAFT', 'CHECKING'],
  READY: ['DRAFT', 'STARTING'],
  STARTING: ['RUNNING', 'FAILED', 'STOPPING'],
  RUNNING: ['APP_READY', 'FAILED', 'STOPPING'],
  APP_READY: ['FAILED', 'STOPPING'],
  FAILED: ['STOPPING'],
  STOPPING: ['STOPPED', 'STOP_FAILED'],
  STOP_FAILED: ['STOPPING'],
  STOPPED: [],
});

// Events name the requested destination. Intent changes use DRAFT, which
// invalidates both the preflight and any confirmation associated with it.
export function transition(state, event) {
  if (!Object.hasOwn(transitions, state) || !transitions[state].includes(event)) throw new RunnerError('SESSION_TRANSITION_INVALID');
  return event;
}
