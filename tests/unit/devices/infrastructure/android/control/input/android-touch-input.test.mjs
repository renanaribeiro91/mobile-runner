import test from 'node:test';
import assert from 'node:assert/strict';
import { createAndroidInput, touchPlan } from '../../../../../../../src/contexts/devices/infrastructure/android/control/input/android-input.mjs';

const phases = plan => plan.map(step => step.phase);

function rig({ failAt = Infinity } = {}) {
  const events = []; const fallbacks = []; const reports = []; const waits = [];
  const injector = { touch: async (phase, x, y) => { if (events.length >= failAt) throw new Error('o servidor caiu'); events.push([phase, x, y]); } };
  const input = createAndroidInput({ injector, fallback: async action => { fallbacks.push(action); }, report: reason => reports.push(reason), sleep: async ms => { waits.push(ms); } });
  return { input, events, fallbacks, reports, waits };
}

test('toque e toque longo: o dedo desce, espera o tempo real e levanta no mesmo ponto', () => {
  assert.deepEqual(touchPlan({ action: 'tap', x: 10, y: 20 }), [{ phase: 'down', x: 10, y: 20, waitMs: 20 }, { phase: 'up', x: 10, y: 20, waitMs: 0 }]);
  assert.deepEqual(touchPlan({ action: 'long_press', x: 10, y: 20 }), [{ phase: 'down', x: 10, y: 20, waitMs: 800 }, { phase: 'up', x: 10, y: 20, waitMs: 0 }]);
  assert.equal(touchPlan({ action: 'long_press', x: 1, y: 2, durationMs: 1500 })[0].waitMs, 1500);
});

test('deslizar anda a reta em passos do ritmo da tela e levanta em movimento; arrastar segura, anda e espera antes de levantar (sem fling)', () => {
  const swipe = touchPlan({ action: 'swipe', x: 0, y: 100, x2: 0, y2: 900, durationMs: 250 });
  assert.equal(swipe[0].phase, 'down');
  assert.equal(swipe[0].waitMs, 0);
  assert.equal(swipe.at(-1).phase, 'up');
  assert.deepEqual(swipe.at(-1), { phase: 'up', x: 0, y: 900, waitMs: 0 });
  const moves = swipe.slice(1, -1);
  assert.equal(moves.length, 16);
  assert.deepEqual(moves.at(-1), { phase: 'move', x: 0, y: 900, waitMs: 0 });
  assert.ok(moves.slice(0, -1).every(step => step.waitMs === 16));
  assert.deepEqual(moves.map(step => step.y), [...moves.map(step => step.y)].sort((a, b) => a - b));

  const drag = touchPlan({ action: 'drag', x: 0, y: 100, x2: 0, y2: 900, durationMs: 800 });
  assert.equal(drag[0].waitMs, 150, 'segura antes de andar');
  assert.equal(drag.slice(1, -1).length, 50);
  assert.ok(drag.slice(1, -1).every(step => step.waitMs === 16), 'a última espera também: a lista para onde foi arrastada');
  assert.equal(drag.at(-1).phase, 'up');
  assert.equal(touchPlan({ action: 'drag', x: 0, y: 0, x2: 100, y2: 100 }).slice(1, -1).length, 25);
  assert.equal(touchPlan({ action: 'swipe', x: 0, y: 0, x2: 5, y2: 5, durationMs: 50 }).slice(1, -1).length, 4);
});

test('os gestos de toque passam pelo injetor, na ordem, com as esperas; o fallback não é usado', async () => {
  const { input, events, fallbacks, waits } = rig();
  await input.input({ action: 'tap', x: 10, y: 20 });
  assert.deepEqual(events, [['down', 10, 20], ['up', 10, 20]]);
  assert.deepEqual(waits, [20]);
  assert.deepEqual(fallbacks, []);
  assert.equal(input.live(), true);
});

test('texto, tecla e limpar seguem pelo adb shell input', async () => {
  const { input, events, fallbacks } = rig();
  for (const action of [{ action: 'text', text: 'oi' }, { action: 'key', key: 'back' }, { action: 'clear', length: 3 }]) await input.input(action);
  assert.equal(events.length, 0);
  assert.equal(fallbacks.length, 3);
});

test('o injetor que não sobe manda o gesto inteiro ao toque comum e avisa uma vez; os próximos gestos já vão direto', async () => {
  const { input, events, fallbacks, reports } = rig({ failAt: 0 });
  await input.input({ action: 'tap', x: 1, y: 2 });
  await input.input({ action: 'swipe', x: 1, y: 2, x2: 3, y2: 4 });
  assert.deepEqual(fallbacks.map(action => action.action), ['tap', 'swipe']);
  assert.deepEqual(reports, ['o servidor caiu']);
  assert.equal(events.length, 0);
  assert.equal(input.live(), false);
});

test('um injetor que cai no meio do gesto não repete o gesto pelo toque comum: o erro sobe e o resto vai pelo fallback', async () => {
  const { input, events, fallbacks, reports } = rig({ failAt: 2 });
  await assert.rejects(input.input({ action: 'swipe', x: 0, y: 0, x2: 0, y2: 100 }), /o servidor caiu/);
  assert.equal(events.length, 2);
  assert.deepEqual(fallbacks, []);
  assert.equal(reports.length, 1);
  await input.input({ action: 'tap', x: 1, y: 1 });
  assert.deepEqual(fallbacks.map(action => action.action), ['tap']);
});

test('o dedo ao vivo repassa cada evento; sem injetor recusa com o motivo que a janela mostra', async () => {
  const { input, events, reports } = rig();
  await input.touch('down', 5, 6);
  await input.touch('move', 7, 8);
  await input.touch('cancel', 7, 8);
  assert.deepEqual(events, [['down', 5, 6], ['move', 7, 8], ['cancel', 7, 8]]);
  const broken = rig({ failAt: 0 });
  await assert.rejects(broken.input.touch('down', 1, 1), error => error.code === 'OPERATION_UNSUPPORTED' && /soltar/.test(error.details.reason));
  await assert.rejects(broken.input.touch('move', 1, 1), error => error.code === 'OPERATION_UNSUPPORTED');
  assert.equal(broken.reports.length, 1);
  assert.deepEqual(reports, []);
});
