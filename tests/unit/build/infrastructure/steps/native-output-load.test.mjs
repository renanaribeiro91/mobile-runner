import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { runStep } from '../../../../../src/contexts/build/infrastructure/steps/run-step.mjs';

// A compiler prints tens of megabytes; with the team's variables hidden from every line, the core must still answer while it reads them.
const LOOP_BUDGET_MS = 100;
const printer = `
const total = 50 * 1024 * 1024; let sent = 0, i = 0;
const line = n => n % 5 === 0 ? 'CompileC /Users/x/Library/Developer/Xcode/DerivedData/App/Build/Intermediates.noindex/Pods.build/Debug-iphonesimulator/Foo.build/Objects-normal/arm64/File' + n + '.o /Users/x/work/Pods/Foo/Classes/File' + n + '.m normal arm64 objective-c'
  : 'warning: File' + n + '.m:12:3: nada que mereça atenção nesta linha ' + 'x'.repeat(60);
function pump() { while (sent < total) { let text = ''; for (let k = 0; k < 400; k++) text += line(i++) + '\\n'; sent += text.length; if (!process.stdout.write(text)) return process.stdout.once('drain', pump); } }
pump();`;

test('50 MB de saída do xcodebuild com 150 variáveis escondidas não travam o loop do core por mais de 100 ms', async () => {
  const secretValues = Array.from({ length: 150 }, (_, index) => `valor-secreto-${index}-${'q'.repeat(20 + index % 40)}`);
  const events = [];
  const delay = monitorEventLoopDelay({ resolution: 5 });
  delay.enable();
  const result = await runStep({ file: process.execPath, args: ['-e', printer], cwd: process.cwd(), env: process.env,
    logStore: { append: async event => { events.push(event); } }, secretValues, workspaceRoot: '/Users/x/work', idleMs: 120000 });
  delay.disable();
  assert.equal(result.code, 0);
  assert.ok(events.length > 0 && events.every(event => !event.lines.some(line => secretValues.some(value => line.includes(value)))));
  const worstMs = delay.max / 1e6;
  assert.ok(worstMs < LOOP_BUDGET_MS, `o loop ficou ${Math.round(worstMs)} ms sem responder (limite ${LOOP_BUDGET_MS} ms)`);
});

test('a saída termina inteira e em ordem mesmo quando a leitura pausa por acúmulo', async () => {
  const lines = [];
  const script = "for (let i = 0; i < 200000; i++) process.stdout.write('linha ' + i + '\\n');";
  const result = await runStep({ file: process.execPath, args: ['-e', script], cwd: process.cwd(), env: process.env,
    logStore: { append: async event => { lines.push(...event.lines); } }, secretValues: [], workspaceRoot: '', idleMs: 120000 });
  assert.equal(result.code, 0);
  assert.equal(lines.length, 200000);
  assert.ok(lines.every((line, index) => line === `linha ${index}`));
});

test('um passo que continua escrevendo não é interrompido pelo prazo de silêncio; um que cala é', async () => {
  const writing = "let n = 0; const timer = setInterval(() => { console.log('compilando ' + n); if (++n === 8) clearInterval(timer); }, 100);";
  const run = (script, idleMs) => runStep({ file: process.execPath, args: ['-e', script], cwd: process.cwd(), env: process.env,
    logStore: { append: async () => {} }, secretValues: [], workspaceRoot: '', idleMs });
  assert.equal((await run(writing, 400)).code, 0);
  await assert.rejects(run('setInterval(() => {}, 1000)', 300), { code: 'NATIVE_BUILD_TIMEOUT' });
});

test('um passo de build que imprime para sempre termina no teto total', async () => {
  await assert.rejects(runStep({ file: process.execPath, args: ['-e', "setInterval(() => console.log('compilando'), 50);"], cwd: process.cwd(), env: process.env,
    logStore: { append: async () => {} }, secretValues: [], workspaceRoot: '', idleMs: 5000, ceilingMs: 400 }), { code: 'NATIVE_BUILD_TIMEOUT' });
});
