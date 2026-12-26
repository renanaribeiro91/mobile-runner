import test from 'node:test';
import assert from 'node:assert/strict';
import { latestImageFirst, startControlScreen } from '../../../../../../src/contexts/devices/application/session/control/control-screen.mjs';

const pending = reason => Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { pending: true, reason } });
const flush = () => new Promise(resolve => setImmediate(resolve));

/** The same screen waiter serves every device that needs its control opened before it streams. */
for (const device of ['Simulador do iPhone', 'iPhone físico']) {
  test(`${device}: avisa enquanto prepara, transmite quando abre e para com a sessão`, async () => {
    let answers = [pending('compilando'), pending('abrindo')];
    const frames = [], streams = [];
    const screen = startControlScreen({ source: async () => { const next = answers.shift(); if (next) throw next; return { url: 'http://x' }; }, stream: options => { streams.push(options.url); return { stop() { streams.push('stop'); } }; },
      emit: frame => frames.push(frame), wait: async () => {} });
    await flush(); await flush(); await flush();
    assert.deepEqual(frames, [{ kind: 'wait', text: 'compilando' }, { kind: 'wait', text: 'abrindo' }]);
    assert.deepEqual(streams, ['http://x']);
    screen.stop();
    assert.deepEqual(streams, ['http://x', 'stop']);
  });

  test(`${device}: segue esperando enquanto o agente abre, sem prazo próprio, e termina com a causa quando ele falha`, async () => {
    let calls = 0;
    const frames = [];
    startControlScreen({ source: async () => { calls += 1; if (calls > 50) throw Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { reason: 'o agente não abriu em 120 s' } }); throw pending('o agente está abrindo'); },
      stream: () => ({ stop() {} }), emit: frame => frames.push(frame), wait: async () => {} });
    for (let i = 0; i < 60; i += 1) await flush();
    assert.equal(frames.filter(frame => frame.kind === 'wait').length, 50);
    assert.deepEqual(frames.at(-1), { kind: 'end', reason: 'WDA_UNAVAILABLE', detail: 'o agente não abriu em 120 s' });
    assert.equal(frames.filter(frame => frame.kind === 'end').length, 1);
  });

  test(`${device}: uma falha de verdade termina na hora com o código dela`, async () => {
    const frames = [];
    startControlScreen({ source: async () => { throw Object.assign(new Error(), { code: 'IOS_DEVICE_LOCKED' }); }, stream: () => ({ stop() {} }), emit: frame => frames.push(frame), wait: async () => {} });
    await flush();
    assert.deepEqual(frames, [{ kind: 'end', reason: 'IOS_DEVICE_LOCKED', detail: undefined }]);
  });
}

test('a janela atrasada recebe só a imagem mais nova; tamanho, fim e dados H.264 passam inteiros e na ordem', () => {
  let clock = 0, due = null;
  const sent = [];
  const emit = latestImageFirst(frame => sent.push(frame), { intervalMs: 33, now: () => clock, setTimer: (run, ms) => { due = { run, ms }; return { unref() {} }; }, clearTimer: () => { due = null; } });
  emit({ kind: 'meta', width: 1, height: 1 });
  emit({ kind: 'image', data: 'a' });
  assert.deepEqual(sent.map(frame => frame.data ?? frame.kind), ['meta', 'a'], 'o primeiro quadro sai na hora');
  clock = 10;
  emit({ kind: 'image', data: 'b' }); emit({ kind: 'image', data: 'c' }); emit({ kind: 'image', data: 'd' });
  assert.equal(sent.length, 2, 'os quadros dentro do intervalo esperam');
  assert.equal(due.ms, 23);
  clock = 33; due.run();
  assert.deepEqual(sent.map(frame => frame.data ?? frame.kind), ['meta', 'a', 'd'], 'só o mais novo sai');
  emit({ kind: 'image', data: 'e' });
  emit({ kind: 'h264', data: 'x' });
  emit({ kind: 'end', reason: 'DEVICE_UNREACHABLE' });
  assert.deepEqual(sent.slice(3).map(frame => frame.data ?? frame.kind), ['e', 'x', 'end'], 'a imagem que esperava sai antes do que veio depois');
  emit({ kind: 'image', data: 'f' }); emit.stop();
  assert.equal(due, null);
  assert.equal(sent.length, 6, 'parar descarta o que esperava');
});

test('com o controle mudo ou o iPhone bloqueado, a tela aparece pelo outro caminho, e o controle assume quando abre', async () => {
  const frames = [], stops = [];
  let open = false, beside;
  const waiting = Object.assign(new Error('x'), { details: { pending: true, otherWay: true, reason: 'digite o código' } });
  const screen = startControlScreen({
    source: async () => { if (!open) throw waiting; return { url: 'u' }; },
    stream: () => { frames.push({ kind: 'controle' }); return { stop: () => stops.push('controle') }; },
    other: emit => { beside = emit; return { stop: () => stops.push('outro') }; },
    emit: frame => frames.push(frame), wait: () => new Promise(resolve => setTimeout(resolve, 2)),
  });
  const until = async check => { for (let i = 0; i < 500; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 1)); } assert.fail('não aconteceu a tempo'); };
  await until(() => beside);
  beside({ kind: 'wait', text: 'abra o app da Apple' });
  assert.ok(!frames.some(frame => /Apple/.test(frame.text ?? '')), 'o outro caminho não pede nada à pessoa');
  beside({ kind: 'meta', width: 2, height: 4, interactive: true }); beside({ kind: 'image', data: 1 });
  assert.deepEqual(frames.slice(-2).map(frame => [frame.kind, frame.viewOnly]), [['meta', true], ['image', undefined]]);
  const said = frames.length;
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(frames.length, said, 'com imagem na tela, nenhum texto de espera');
  open = true;
  await until(() => frames.at(-1).kind === 'controle');
  assert.deepEqual(stops, ['outro']);
  screen.stop();
});
