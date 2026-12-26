import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/helpers.mjs';
import { startRecording } from '../../../../../src/contexts/devices/infrastructure/screen/screen-recording.mjs';

/** Um celular Android cuja cópia do vídeo responde como `pull` mandar. */
async function recordOnce(t, pull) {
  const file = path.join(await fixture(t), 'video.mp4');
  const child = Object.assign(new EventEmitter(), { kill() {} });
  const removed = [], tries = [];
  const exec = async (_adb, args, timeout) => {
    if (args.includes('pkill')) child.emit('close', 0);
    if (args.includes('pull')) { tries.push(timeout); await pull(tries.length, args.at(-1)); }
    if (args.includes('rm')) removed.push(args.at(-1));
    return '';
  };
  const recording = await startRecording('android', 'emulator-5554', file, { exec, start: () => child, tool: async () => 'adb' });
  return { file, files: await recording.stop(), removed, tries };
}

test('uma cópia que cai no meio é tentada de novo, e o vídeo só sai do celular depois de copiado', async t => {
  const { file, files, removed, tries } = await recordOnce(t, async (count, local) => { await writeFile(local, 'parte'); if (count === 1) throw new Error('conexão caiu'); });
  assert.deepEqual(files, [file]);
  assert.equal(tries.length, 2);
  assert.equal(removed.length, 1);
  // Uma parte tem até 130 MB: pelo Wi-Fi isso passa de um minuto.
  assert.ok(tries[0] >= 600000);
});

test('um vídeo que não pôde ser copiado fica no celular e não deixa um pedaço no computador', async t => {
  const { file, files, removed } = await recordOnce(t, async (_count, local) => { await writeFile(local, 'parte'); throw new Error('conexão caiu'); });
  assert.deepEqual(files, []);
  assert.deepEqual(removed, []);
  await assert.rejects(access(file));
});
