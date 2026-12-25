import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createStrayErrorLog } from '../../../../../src/shared/process/failures/stray-errors.mjs';
import { STRAY_ERRORS_FILE } from '../../../../../src/shared/process/failures/stray-errors.constants.mjs';

const folder = async t => { const root = await mkdtemp(path.join(os.tmpdir(), 'stray-')); t.after(() => rm(root, { recursive: true, force: true })); return root; };

test('erro inesperado fica registrado uma vez por minuto, sem credencial', async t => {
  const root = await folder(t);
  let at = 0;
  const log = createStrayErrorLog({ root, origin: 'motor', now: () => at });
  const error = new Error('falhou com token=abc123');
  log(error); log(error);
  at = 61_000; log(error);
  const text = await readFile(path.join(root, STRAY_ERRORS_FILE), 'utf8');
  assert.equal(text.match(/\[motor\] Error: falhou/g)?.length, 2);
  assert.doesNotMatch(text, /abc123/);
});

test('o registro não cresce sem limite e uma pasta que não existe não vira outra falha', async t => {
  const root = await folder(t), file = path.join(root, STRAY_ERRORS_FILE);
  await writeFile(file, 'x'.repeat(600 * 1024));
  createStrayErrorLog({ root, origin: 'motor' })(new Error('novo'));
  assert.ok((await stat(file)).size < 10_000);
  assert.equal((await stat(`${file}.1`)).size, 600 * 1024);
  createStrayErrorLog({ root: path.join(root, 'nada'), origin: 'motor' })('texto');
});

test('conexão que cai sem ninguém escutando e temporizador que falha não encerram o processo', async t => {
  const root = await folder(t), module = new URL('../../../../../src/shared/process/failures/stray-errors.mjs', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import net from 'node:net';
    import { createStrayErrorLog, onStrayError } from ${JSON.stringify(module)};
    onStrayError(createStrayErrorLog({ root: ${JSON.stringify(root)}, origin: 'motor' }));
    setTimeout(() => { throw new Error('temporizador'); }, 5);
    Promise.reject(new Error('promessa'));
    const server = net.createServer(() => {}).listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => net.connect(port, '127.0.0.1')); });
    setTimeout(() => console.log('vivo'), 300);`], { encoding: 'utf8' });
  assert.equal(run.stdout.trim(), 'vivo');
  const text = await readFile(path.join(root, STRAY_ERRORS_FILE), 'utf8');
  for (const word of ['temporizador', 'promessa', 'ECONNREFUSED']) assert.match(text, new RegExp(word));
});
