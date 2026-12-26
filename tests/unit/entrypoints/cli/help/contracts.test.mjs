import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArguments } from '../../../../../src/entrypoints/cli/arguments/arguments.mjs';

test('CLI rejects arbitrary command/unknown args without reflecting values', () => {
  assert.throws(() => parseArguments(['session', 'start', '--command', 'secret']), { code: 'ARGUMENT_INVALID' });
  assert.throws(() => parseArguments(['run', 'extra']), { code: 'COMMAND_INVALID' });
  for (const command of ['dry', 'run', 'status', 'stop', 'cleanup', 'recover', 'gate-zero']) {
    assert.throws(() => parseArguments([command]), { code: 'COMMAND_INVALID' });
  }
  assert.throws(() => parseArguments(['doctor', '--unknown-flag', 'value']), { code: 'ARGUMENT_INVALID' });
  assert.equal(parseArguments(['session', 'plan', '--repo', 'example', '--json']).options.repo, 'example');
});
