import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { runProjectSteps } from '../../../../../src/contexts/projects/application/execution/project-steps.mjs';

const node = { nodePath: process.execPath, npmCliPath: null };

test('passos rodam em ordem na cópia do projeto; o que falha para tudo e diz qual foi', async t => {
  const root = await fixture(t);
  const logs = [];
  const steps = [
    ['node', '-e', "require('fs').writeFileSync('um.txt', process.env.MARCA)"],
    ['node', '-e', "require('fs').appendFileSync('um.txt', '-dois'); process.exit(3)"],
    ['node', '-e', "require('fs').writeFileSync('tres.txt', 'nunca')"],
  ];
  await assert.rejects(runProjectSteps({ steps, workspace: root, sessionRoot: root, node, env: { MARCA: 'valor-1' }, log: async (...entry) => { logs.push(entry); } }),
    error => error.code === 'STEP_PROCESS_FAILED' && error.details?.step === 2);
  assert.equal(await readFile(path.join(root, 'um.txt'), 'utf8'), 'valor-1-dois');
  await assert.rejects(readFile(path.join(root, 'tres.txt')), { code: 'ENOENT' });
  const messages = logs.map(([, , message]) => message);
  assert.deepEqual(messages.slice(0, 2), ['Passo 1 de 3: node -e …', 'Passo 2 de 3: node -e …']);
  assert.match(messages.at(-1), /^O passo 2 de 3 falhou/);
});

test('sem passos não executa nada', async t => {
  const root = await fixture(t);
  const logs = [];
  await runProjectSteps({ steps: undefined, workspace: root, sessionRoot: root, node, env: {}, log: async (...entry) => { logs.push(entry); } });
  assert.deepEqual(logs, []);
});
