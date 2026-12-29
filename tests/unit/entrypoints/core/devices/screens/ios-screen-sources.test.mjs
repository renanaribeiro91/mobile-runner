import test from 'node:test';
import assert from 'node:assert/strict';
import { createIosScreenSources } from '../../../../../../src/entrypoints/core/devices/screens/ios-screen-sources.mjs';

test('a tela do Simulador vem dele mesmo desde o começo, com o controle ainda abrindo', () => {
  const asked = [], stream = { stop() {} }, emit = () => {};
  const { open } = createIosScreenSources({
    control: { hand: { warm() {} }, prepareControl: (...args) => asked.push(['prepara', ...args]), controlNow: () => ({ state: 'preparing' }), controls: { screenOf: () => { throw new Error('não espera o controle'); } } },
    simulators: { shows: () => true, show: (...args) => { asked.push(['mostra', ...args]); return stream; } },
  });
  const device = '11111111-2222-4333-8444-555555555555';
  assert.deepEqual(open('sessao', { platform: 'ios', device: { id: device } }, emit), { stream, byControl: true, mixed: true });
  assert.deepEqual(asked, [['prepara', 'sessao', 'ios', device], ['mostra', device, emit]]);
});
