import test from 'node:test';
import assert from 'node:assert/strict';
import { startControlScreen } from '../../src/application/control-screen.mjs';
import { CONTROL_PREPARE_MS } from '../../src/domain/device-states.mjs';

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

  test(`${device}: sem resposta no prazo a tela termina com o motivo e a causa, em vez de esperar para sempre`, async () => {
    let at = 0;
    const frames = [];
    startControlScreen({ source: async () => { throw pending('o agente está abrindo'); }, stream: () => ({ stop() {} }), emit: frame => frames.push(frame),
      wait: async () => { at += CONTROL_PREPARE_MS; }, now: () => at });
    await flush(); await flush(); await flush();
    assert.deepEqual(frames.at(-1), { kind: 'end', reason: 'CONTROL_NOT_READY', detail: 'o agente está abrindo' });
    assert.equal(frames.filter(frame => frame.kind === 'end').length, 1);
  });

  test(`${device}: fonte que nunca responde também termina no prazo, com um só fim`, async () => {
    const frames = [];
    startControlScreen({ source: () => new Promise(() => {}), stream: () => ({ stop() {} }), emit: frame => frames.push(frame), prepareMs: 20 });
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual(frames, [{ kind: 'end', reason: 'CONTROL_NOT_READY', detail: undefined }]);
  });

  test(`${device}: uma falha de verdade termina na hora com o código dela`, async () => {
    const frames = [];
    startControlScreen({ source: async () => { throw Object.assign(new Error(), { code: 'IOS_DEVICE_LOCKED' }); }, stream: () => ({ stop() {} }), emit: frame => frames.push(frame), wait: async () => {} });
    await flush();
    assert.deepEqual(frames, [{ kind: 'end', reason: 'IOS_DEVICE_LOCKED', detail: undefined }]);
  });
}
