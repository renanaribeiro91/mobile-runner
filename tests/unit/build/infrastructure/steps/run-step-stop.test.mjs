import test from 'node:test';
import assert from 'node:assert/strict';
import { runStep } from '../../../../../src/contexts/build/infrastructure/steps/run-step.mjs';

test('etapa que começa com a sessão já parada termina na hora, em vez de compilar até o fim', async () => {
  const stopped = new AbortController(); stopped.abort();
  const began = Date.now();
  await assert.rejects(runStep({ file: process.execPath, args: ['-e', 'setTimeout(() => {}, 8000)'], cwd: process.cwd(), env: process.env, logStore: { append: async () => {} }, secretValues: [], workspaceRoot: process.cwd(), signal: stopped.signal }), { name: 'AbortError' });
  assert.ok(Date.now() - began < 5000);
});
