import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, utimes } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { createSession, listSessions } from '../../../../../src/contexts/sessions/application/store/session-store.mjs';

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

test('uma sessão apagada enquanto a lista é lida sai da lista sem derrubar as outras', async t => {
  const root = await fixture(t);
  const kept = await createSession(root);
  const { rm } = await import('node:fs/promises');
  for (let round = 0; round < 10; round++) {
    const made = await Promise.all(Array.from({ length: 20 }, () => createSession(root)));
    const removing = Promise.all(made.map(session => rm(session.root, { recursive: true, force: true })));
    assert.ok((await listSessions(root)).some(session => session.id === kept.state.id));
    await removing;
  }
});
