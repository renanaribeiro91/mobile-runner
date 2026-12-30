import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createSimulatorScreens } from '../../../../../../../src/contexts/devices/infrastructure/ios/simulator/screen/simulator-screen.mjs';
import { SIMULATOR_SOURCE } from '../../../../../../../src/contexts/devices/infrastructure/ios/simulator/screen/simulator-helper.mjs';
import { ensureHelper } from '../../../../../../../src/contexts/devices/infrastructure/ios/mirroring/mirroring-helper.mjs';

const UDID = '00000000-0000-0000-0000-000000000001';
/** The smallest JPEG header that says a size, closed. */
const picture = (width, height) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
function setup() {
  const children = [], frames = [];
  const start = (file, args) => {
    const child = Object.assign(new EventEmitter(), { args, typed: [], stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => {} });
    child.stdin = { on: () => {}, write: text => child.typed.push(text) };
    children.push(child);
    return child;
  };
  const screens = createSimulatorScreens({ helper: async () => '/auxiliar', start });
  const show = async () => { const stream = screens.show(UDID, frame => frames.push(frame)); await new Promise(setImmediate); return { stream, child: children.at(-1) }; };
  return { screens, frames, show };
}

test('o toque acompanha o dedo no simulador assim que a tela aparece, na medida da imagem, sem esperar o controle', async () => {
  const { screens, frames, show } = setup();
  const { stream, child } = await show();
  assert.deepEqual(child.args, [UDID, '60']);
  assert.equal(screens.canTouch(UDID), false, 'sem imagem ainda não há medida para o toque');
  child.stdout.emit('data', picture(1000, 2000));
  assert.deepEqual(frames.map(frame => frame.kind), ['meta', 'image']);
  assert.equal(screens.canTouch(UDID), true);
  for (const [phase, y] of [['down', 1000], ['move', 500], ['cancel', 500]]) await screens.touch(UDID, phase, 250, y);
  assert.deepEqual(child.typed, ['down 0.25 0.5\n', 'move 0.25 0.25\n', 'up 0.25 0.25\n']);
  stream.stop();
  assert.equal(screens.canTouch(UDID), false);
  await assert.rejects(screens.touch(UDID, 'down', 1, 1), { code: 'OPERATION_UNSUPPORTED' });
});

test('um Xcode que mostra a tela mas não aceita o toque deixa o toque com o controle do simulador', async () => {
  const { screens, show } = setup();
  const { child } = await show();
  child.stderr.emit('data', 'look\n');
  child.stdout.emit('data', picture(1000, 2000));
  assert.equal(screens.canTouch(UDID), false);
  assert.equal(screens.shows(UDID), true);
});

test('um simulador que não aparece por este caminho passa para o controle dele, e uma imagem zera a conta', async () => {
  const { screens, frames, show } = setup();
  const fails = async () => { const { child } = await show(); child.stderr.emit('data', 'unsupported\n'); child.emit('close'); await new Promise(setImmediate); };
  await fails(); await fails();
  assert.equal(screens.shows(UDID), true);
  (await show()).child.stdout.emit('data', picture(10, 20));
  await fails(); await fails(); await fails();
  assert.equal(screens.shows(UDID), false);
  assert.equal(frames.at(-1).kind, 'end');
});

test('um simulador desligado ou reiniciando não conta como impossível de mostrar: a tela direta volta com ele', async () => {
  const { screens, show } = setup();
  for (let time = 0; time < 5; time++) { const { child } = await show(); child.stderr.emit('data', 'off\n'); child.emit('close'); await new Promise(setImmediate); }
  assert.equal(screens.shows(UDID), true);
});

test('o programa do simulador compila de verdade com o Xcode deste Mac, acha nele o toque e recusa um simulador que não existe', { timeout: 200000 }, async t => {
  if (!await access('/Library/Developer/PrivateFrameworks/CoreSimulator.framework').then(() => true, () => false)) { t.skip('só num Mac com Xcode'); return; }
  const root = await mkdtemp(path.join(tmpdir(), 'mr-sim-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const binary = await ensureHelper({ root, source: SIMULATOR_SOURCE });
  const { code, said } = await new Promise(resolve => execFile(binary, [UDID, '60'], { timeout: 60000 }, (error, _out, stderr) => resolve({ code: error?.code, said: stderr })));
  assert.equal(code, 2);
  assert.match(said, /missing/);
  assert.doesNotMatch(said, /look/, 'o Xcode deste Mac tem o toque do Simulador');
});
