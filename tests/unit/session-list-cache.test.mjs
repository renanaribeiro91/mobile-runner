import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, utimes } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { createSession, listSessions } from '../../src/application/session.mjs';

test('listar de novo uma sessão que não mudou não relê o estado; mudou, relê', async t => {
  const root = await fixture(t);
  const session = await createSession(root);
  const file = path.join(session.root, 'session.json');
  await utimes(file, 1e9, 1e9);
  assert.equal((await listSessions(root))[0].state, 'CREATED');
  const swapped = (await readFile(file, 'utf8')).replace('"CREATED"', '"STOPPED"');
  await writeFile(file, swapped);
  await utimes(file, 1e9, 1e9);
  assert.equal((await listSessions(root))[0].state, 'CREATED', 'unchanged stat: served from memory');
  await writeFile(file, swapped.replace('"STOPPED"', '"FAILED" '));
  assert.equal((await listSessions(root))[0].state, 'FAILED', 'changed stat: read again');
});

test('o que a listagem devolve pode ser alterado sem contaminar a próxima', async t => {
  const root = await fixture(t);
  await createSession(root);
  (await listSessions(root))[0].state = 'MUTATED';
  assert.equal((await listSessions(root))[0].state, 'CREATED');
});
