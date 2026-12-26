import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { runIdle } from '../../../../../../src/shared/process/execution/idle/run-idle.mjs';
import { createWorkingCopy } from '../../../../../../src/contexts/source/infrastructure/git/working-copy/working-copy.mjs';

const writing = "let n = 0; const t = setInterval(() => { process.stderr.write('Receiving objects ' + n + '%\\n'); if (++n === 8) { clearInterval(t); console.log('ok'); } }, 100);";

test('um programa que continua escrevendo no stderr passa do prazo de silêncio; um que cala é morto com a causa', async () => {
  const done = await runIdle(process.execPath, ['-e', writing], { idleMs: 400 });
  assert.equal(done.stdout.trim(), 'ok');
  await assert.rejects(runIdle(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { idleMs: 250 }), error => { assert.equal(error.idle, true); assert.equal(error.killed, true); return true; });
});

test('saída diferente de zero rejeita com o stderr', async () => {
  await assert.rejects(runIdle(process.execPath, ['-e', "console.error('boom'); process.exit(3)"], { idleMs: 2000 }), error => { assert.equal(error.code, 3); assert.match(error.stderr, /boom/); assert.equal(error.idle, false); return true; });
});

test('a cópia de trabalho sai de um repositório real com --progress e sem prazo total', async t => {
  const root = await fixture(t), source = path.join(root, 'source');
  await mkdir(source);
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { stdio: 'ignore' });
  git('init', '-b', 'main'); git('config', 'user.name', 'F'); git('config', 'user.email', 'f@example.invalid');
  await writeFile(path.join(source, 'a.txt'), 'a'); git('add', '.'); git('commit', '-m', 'one');
  const clone = path.join(root, 'bare'); execFileSync('git', ['clone', '--quiet', source, clone]);
  await createWorkingCopy({ source: clone, target: path.join(root, 'copy'), branch: 'main', idleMs: 20000 });
  assert.equal(execFileSync('git', ['-C', path.join(root, 'copy'), 'rev-parse', '--abbrev-ref', 'HEAD']).toString().trim(), 'main');
});

test('o teto total mata o que imprime para sempre, e a saída acima do orçamento guarda só o fim e avisa que cortou', async () => {
  await assert.rejects(runIdle(process.execPath, ['-e', "setInterval(() => console.log('x'), 40);"], { idleMs: 5000, ceilingMs: 300 }), error => { assert.equal(error.ceiling, true); assert.equal(error.idle, false); return true; });
  const big = "const line = 'a'.repeat(1023) + '\\n'; for (let i = 0; i < 3000; i++) process.stdout.write(line); process.stdout.write('FIM\\n');";
  const result = await runIdle(process.execPath, ['-e', big], { idleMs: 10000 });
  assert.equal(result.truncated, true);
  assert.ok(Buffer.byteLength(result.stdout) <= 1024 * 1024 + 1024);
  assert.match(result.stdout, /FIM\n$/);
  const small = await runIdle(process.execPath, ['-e', "console.log('pequeno')"], { idleMs: 10000 });
  assert.equal(small.truncated, false);
});

test('um caractere multibyte cortado entre dois pedaços da saída não vira lixo', async () => {
  const script = "const b = Buffer.from('ação'); process.stdout.write(b.subarray(0, 2)); setTimeout(() => process.stdout.write(b.subarray(2)), 80);";
  const result = await runIdle(process.execPath, ['-e', script], { idleMs: 5000 });
  assert.equal(result.stdout, 'ação');
});
