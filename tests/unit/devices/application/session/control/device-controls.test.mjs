import test from 'node:test';
import assert from 'node:assert/strict';
import { createControlRegistry } from '../../../../../../src/contexts/devices/application/session/control/device-controls.mjs';
import { isRunning } from '../../../../../../src/shared/domain/sessions/states/session-states.mjs';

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
  const states = ['CREATED', 'READY', 'STARTING', 'RUNNING', 'APP_READY', 'STOPPING', 'STOPPED', 'STOP_FAILED', 'FAILED'];
  assert.deepEqual(states.filter(state => isRunning({ state })), ['RUNNING', 'APP_READY']);
  assert.equal(isRunning(undefined), false);
});

test('as referências da sessão sobrevivem ao controle quando ele recomeça, e morrem com a sessão', async () => {
  const seen = [];
  const controls = createControlRegistry({ open: (_id, refs) => { seen.push(refs); return { control: {} }; } });
  controls.of('a');
  await controls.drop('a', { keepRefs: true });
  controls.of('a');
  assert.equal(seen[1], seen[0]);
  await controls.drop('a');
  controls.of('a');
  assert.notEqual(seen[2], seen[0]);
});

test('o controle que perdeu o agente é refeito uma vez com os mesmos refs e a chamada repete: quem chama só vê o resultado', async () => {
  const lost = () => Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { reason: 'a sessão terminou' } });
  const opened = [], refsSeen = [];
  const controls = createControlRegistry({ open: (id, refs) => {
    const n = opened.length; opened.push(id); refsSeen.push(refs);
    return { control: { observe: async () => { if (n === 0) throw lost(); return `ok${n}`; } }, close: async () => {} };
  } });
  assert.equal(await controls.of('a').observe(), 'ok1');
  assert.equal(opened.length, 2);
  assert.equal(refsSeen[0], refsSeen[1]);
  assert.equal(await controls.of('a').observe(), 'ok1');
});

test('só o agente perdido refaz o controle: agente ainda abrindo e erro de ação voltam como são', async () => {
  for (const error of [Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { pending: true } }), Object.assign(new Error(), { code: 'DEVICE_LOCKED' })]) {
    let opened = 0;
    const controls = createControlRegistry({ open: () => { opened++; return { control: { send: async () => { throw error; } } }; } });
    await assert.rejects(controls.of('a').send('tap'), { code: error.code });
    assert.equal(opened, 1);
  }
});

test('chamadas que perdem o agente juntas esperam o mesmo controle novo: um só é aberto e nenhum vaza', async () => {
  const lost = () => Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { reason: 'a sessão terminou' } });
  let opened = 0, closed = 0;
  const controls = createControlRegistry({ open: () => {
    const n = opened++;
    return { control: { observe: async () => { if (n === 0) throw lost(); return `ok${n}`; } }, close: async () => { await new Promise(resolve => setTimeout(resolve, 5)); closed++; } };
  } });
  const control = controls.of('a');
  const answers = await Promise.all([control.observe(), control.observe(), control.observe()]);
  assert.deepEqual(answers, ['ok1', 'ok1', 'ok1']);
  assert.equal(opened, 2);
  assert.equal(closed, 1);
  assert.equal(await controls.of('a').observe(), 'ok1');
  assert.equal(opened, 2);
});

test('o toque que pode já ter chegado ao aparelho não se repete; o que nem saiu repete', async () => {
  const taps = [];
  const make = details => createControlRegistry({ open: () => {
    const n = taps.length;
    return { control: { send: async tap => { taps.push(tap); if (n === 0) throw Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details }); return 'ok'; } } };
  } });
  const before = make({ reason: 'o agente do iOS não respondeu' });
  assert.equal(await before.of('a').send('tap'), 'ok');
  assert.equal(taps.length, 2);
  taps.length = 0;
  const after = make({ reason: 'o agente do iOS não respondeu', maybeSent: true });
  await assert.rejects(after.of('a').send('tap'), { code: 'WDA_UNAVAILABLE' });
  assert.equal(taps.length, 1);
});

test('controle criado com a chave desligada: ligar depois aquece o agente dele, e sem controle não há o que aquecer', () => {
  let warmed = 0;
  const controls = createControlRegistry({ open: () => ({ control: {}, warm: () => { warmed++; } }) });
  assert.equal(controls.warm('a'), undefined);
  controls.of('a');
  controls.warm('a');
  assert.equal(warmed, 1);
});
