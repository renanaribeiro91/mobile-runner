import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { supervisedCommand } from '../../../../../../src/shared/process/execution/child/supervised-command.mjs';

const node = await resolveBinary('node');

test('supervised command timeout waits for child tree cleanup', async t => {
  const cwd = await fixture(t);
  await assert.rejects(supervisedCommand({ file: node, args: ['-e', 'setInterval(()=>{},1000)'], cwd, env: {}, idleMs: 250 }), error => {
    assert.equal(error.code, 'STEP_TIMEOUT'); assert.equal(error.details.cleanupFailed, false); return true;
  });
});

test('um passo que continua escrevendo passa do prazo de silêncio sem ser interrompido', async t => {
  const cwd = await fixture(t);
  // Node can take over a second to boot on a loaded machine: the silence limit leaves room for it, and the step still runs well past it.
  const script = "console.log('início'); let n = 0; const timer = setInterval(() => { console.log('progresso ' + n); if (++n === 8) { clearInterval(timer); } }, 400);";
  const result = await supervisedCommand({ file: node, args: ['-e', script], cwd, env: {}, idleMs: 2000 });
  assert.equal(result.exitCode, 0);
});

test('um passo que imprime para sempre termina no teto total; sem idleMs vale o padrão de 30 min', async t => {
  const cwd = await fixture(t);
  const forever = "setInterval(() => console.log('ainda'), 50);";
  await assert.rejects(supervisedCommand({ file: node, args: ['-e', forever], cwd, env: {}, idleMs: 5000, ceilingMs: 400 }), { code: 'STEP_TIMEOUT' });
  const result = await supervisedCommand({ file: node, args: ['-e', "console.log('rápido')"], cwd, env: {} });
  assert.equal(result.exitCode, 0);
});

test('supervised command abort waits for child tree cleanup', async t => {
  const cwd = await fixture(t); const controller = new AbortController();
  const running = supervisedCommand({ file: node, args: ['-e', 'setInterval(()=>{},1000)'], cwd, env: {}, signal: controller.signal, idleMs: 5000 });
  setTimeout(() => controller.abort(), 300);
  await assert.rejects(running, error => {
    // CANCELLED is emitted only after guardian close has reported successful cleanup.
    assert.equal(error.code, 'CANCELLED'); return true;
  });
});

test('supervised command spawn and event-log errors reject after cleanup', async t => {
  const cwd = await fixture(t);
  await assert.rejects(supervisedCommand({ file: path.join(cwd, 'missing-node'), args: [], cwd, env: {}, idleMs: 3000 }), error => {
    assert.equal(error.code, 'STEP_PROCESS_FAILED'); assert.equal(error.details.cleanupFailed, false); return true;
  });
  await assert.rejects(supervisedCommand({ file: node, args: ['-e', "console.log('ERROR diagnostic')"], cwd, env: {}, idleMs: 3000, onEvent: async () => { throw new Error('sink failed'); } }), error => {
    assert.equal(error.code, 'STEP_LOG_FAILED'); assert.equal(error.details.cleanupFailed, false); return true;
  });
});
test('o código de erro do npm vem depois do bloco de texto que o mostrou, e o bloco leva a hora de abertura', async t => {
  const cwd = await fixture(t);
  const events = [];
  await supervisedCommand({ file: node, args: ['-e', "console.error('npm error code E404'); console.error('npm error 404 pacote não encontrado')"], cwd, env: {}, idleMs: 20000, onEvent: event => events.push(event) });
  const kinds = events.filter(event => event.code !== 'STEP_OUTPUT_REDACTED').map(event => event.code);
  assert.deepEqual(kinds, ['STEP_DIAGNOSTIC', 'NPM_E404']);
  const block = events.find(event => event.code === 'STEP_DIAGNOSTIC');
  assert.deepEqual(block.lines, ['npm error code E404', 'npm error 404 pacote não encontrado']);
  assert.ok(Number.isFinite(Date.parse(block.ts)));
});
