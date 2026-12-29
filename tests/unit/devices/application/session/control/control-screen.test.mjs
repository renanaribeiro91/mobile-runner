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
  emit({ kind: 'video', data: 'x' });
  emit({ kind: 'end', reason: 'DEVICE_UNREACHABLE' });
  assert.deepEqual(sent.slice(3).map(frame => frame.data ?? frame.kind), ['e', 'x', 'end'], 'a imagem que esperava sai antes do que veio depois');
  emit({ kind: 'image', data: 'f' }); emit.stop();
  assert.equal(due, null);
  assert.equal(sent.length, 6, 'parar descarta o que esperava');
});
