import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTROL_STATES, createControlRegistry } from '../../src/application/device-controls.mjs';

function registry() {
  const opened = [], closed = [];
  const controls = createControlRegistry({ open: id => { opened.push(id); return { control: { id }, close: async () => { closed.push(id); } }; } });
  return { controls, opened, closed };
}

test('um controle por sessão: abre no primeiro uso e é o mesmo nos seguintes', () => {
  const { controls, opened } = registry();
  assert.equal(controls.of('a'), controls.of('a'));
  controls.of('b');
  assert.deepEqual(opened, ['a', 'b']);
});

test('olhar não cria: peek só devolve o controle que já existe', () => {
  const { controls, opened } = registry();
  assert.equal(controls.peek('a'), undefined);
  assert.deepEqual(opened, []);
  const made = controls.of('a');
  assert.equal(controls.peek('a'), made);
});

test('quando a sessão acaba o agente do aparelho é fechado, e só o dela; uma sessão nova abre outro', async () => {
  const { controls, opened, closed } = registry();
  controls.of('a'); controls.of('b');
  await controls.drop('a');
  assert.deepEqual(closed, ['a']);
  await controls.drop('a');
  assert.deepEqual(closed, ['a'], 'soltar de novo não fecha duas vezes');
  controls.of('a');
  assert.deepEqual(opened, ['a', 'b', 'a']);
});

test('ao parar o núcleo todos os agentes de aparelho fecham, mesmo quando um deles falha ao fechar', async () => {
  const closed = [];
  const controls = createControlRegistry({ open: id => ({ control: {}, close: async () => { closed.push(id); if (id === 'a') throw new Error('já tinha caído'); } }) });
  controls.of('a'); controls.of('b'); controls.of('c');
  await controls.dropAll();
  assert.deepEqual(closed.sort(), ['a', 'b', 'c']);
  await controls.dropAll();
  assert.equal(closed.length, 3);
});

test('só sessão rodando tem aparelho para controlar', () => {
  assert.deepEqual([...CONTROL_STATES].sort(), ['APP_READY', 'RUNNING']);
});
