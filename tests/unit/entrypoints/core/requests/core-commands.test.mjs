import test from 'node:test';
import assert from 'node:assert/strict';
import { commandTables, createRequestHandler } from '../../../../../src/entrypoints/core/requests/request-handler.mjs';
import { WRITES } from '../../../../../src/entrypoints/core/requests/writes.constants.mjs';

const names = commandTables.flatMap(table => Object.keys(table({})));

test('cada comando tem uma casa só: nenhuma tabela repete o de outra', () => {
  assert.deepEqual(names.filter((name, index) => names.indexOf(name) !== index), []);
});

test('todo comando que muda algo existe', () => {
  assert.deepEqual([...WRITES].filter(name => !names.includes(name)), []);
});

test('um comando desconhecido, ou com nome de método de objeto, é recusado', async () => {
  const handle = createRequestHandler({});
  for (const channel of ['nao.existe', 'constructor', 'toString']) await assert.rejects(handle(channel, {}), { code: 'COMMAND_INVALID' });
});

test('um comando que muda algo não roda quando a pasta de dados é de outro motor', async () => {
  const handle = createRequestHandler({ life: { lock: Promise.resolve(Object.assign(new Error(), { code: 'RUNNER_LOCKED' })) } });
  await assert.rejects(handle('catalog.add', {}), { code: 'RUNNER_LOCKED' });
});
