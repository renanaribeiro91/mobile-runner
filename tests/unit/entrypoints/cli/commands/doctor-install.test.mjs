import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArguments } from '../../../../../src/entrypoints/cli/arguments/arguments.mjs';
import { installNodeFromCli } from '../../../../../src/entrypoints/cli/commands/machine.commands.mjs';

test('CLI exige --yes e aceita cancelamento durante instalação', async () => {
  const parsed = parseArguments(['doctor', '--install', 'node@24.22.1', '--yes', '--json']);
  assert.equal(parsed.command, 'doctor');
  let calls = 0;
  const fake = async (_version, { signal }) => { calls++; await new Promise((_resolve, reject) => { if (signal.aborted) reject(new Error('aborted')); else signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); }); };
  await assert.rejects(installNodeFromCli({ install: 'node@24.22.1' }, { install: fake }), { code: 'NODE_RUNTIME_MISSING' });
  assert.equal(calls, 0);
  const controller = new AbortController();
  const pending = installNodeFromCli(parsed.options, { install: fake, signal: controller.signal });
  controller.abort();
  assert.equal((await pending).status, 'CANCELLED');
  assert.equal(calls, 1);
});
