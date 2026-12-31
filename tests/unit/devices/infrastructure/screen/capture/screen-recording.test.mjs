import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { startRecording } from '../../../../../../src/contexts/devices/infrastructure/screen/capture/screen-recording.mjs';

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
  const ended = await recording.stop().then(files => ({ files }), error => ({ error }));
  return { file, ...ended, removed, tries };
}

test('uma cópia que cai no meio é tentada de novo, e o vídeo só sai do celular depois de copiado', async t => {
  const { file, files, removed, tries } = await recordOnce(t, async (count, local) => { await writeFile(local, 'parte'); if (count === 1) throw new Error('conexão caiu'); });
  assert.deepEqual(files, [file]);
  assert.equal(tries.length, 2);
  assert.equal(removed.length, 1);
  // Uma parte tem até 130 MB: pelo Wi-Fi isso passa de um minuto.
  assert.ok(tries[0] >= 600000);
});

test('um vídeo que não pôde ser copiado fica no celular, a pessoa sabe onde, e não sobra um pedaço no computador', async t => {
  const { file, error, removed } = await recordOnce(t, async (_count, local) => { await writeFile(local, 'parte'); throw new Error('conexão caiu'); });
  assert.equal(error?.code, 'RECORDING_LEFT_ON_PHONE');
  assert.match(JSON.stringify(error), /\/sdcard\/mr-rec-\d+-1\.mp4/);
  assert.deepEqual(removed, []);
  await assert.rejects(access(file));
  await assert.rejects(access(`${file}.part`));
});

test('no Simulador, a gravação só é dada como começada quando ele avisa', async t => {
  const file = path.join(await fixture(t), 'video.mp4'), child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => child.emit('close', 0) });
  let began = false;
  const starting = startRecording('ios', 'B79BD987-E729-4512-B02D-4A60C3A402B9', file, { start: () => child }).then(recording => { began = true; return recording; });
  while (!child.stderr.listenerCount('data')) await new Promise(resolve => { setTimeout(resolve, 5); });
  child.stderr.emit('data', 'Note: No display specified.');
  await new Promise(resolve => { setTimeout(resolve, 20); });
  assert.equal(began, false);
  child.stderr.emit('data', 'Recording started');
  await writeFile(file, 'video');
  assert.deepEqual(await (await starting).stop(), [file]);
});

/** Um Simulador já ocupado por um gravador filho de `parent`. */
async function recordBusy(t, parent) {
  const file = path.join(await fixture(t), 'video.mp4'), device = 'B79BD987-E729-4512-B02D-4A60C3A402B9', ended = [];
  let busy = true;
  const start = () => {
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => child.emit('close', 0) });
    setTimeout(() => { child.stderr.emit('data', busy ? 'A recording is already in progress' : 'Recording started'); if (busy) child.emit('close', 16); }, 5);
    return child;
  };
  const exec = async () => busy ? `  77 ${parent} /x/simctl io ${device} recordVideo --codec=h264 /x/a.mp4\n  78 1 /x/simctl io OUTRO recordVideo --codec=h264 /x/b.mp4\n` : '';
  const recording = startRecording('ios', device, file, { start, exec, kill: (pid, signal) => { ended.push([pid, signal]); busy = false; } });
  return { file, ended, recording };
}

test('o gravador que um Runner fechado deixou no Simulador é encerrado, só ele, e a gravação começa', async t => {
  const { file, ended, recording } = await recordBusy(t, 1);
  const { stop } = await recording;
  await writeFile(file, 'video');
  assert.deepEqual(ended, [[77, 'SIGINT']]);
  assert.deepEqual(await stop(), [file]);
});

test('a gravação de outro programa aberto não é tocada, e a pessoa sabe por que não gravou', async t => {
  const { ended, recording } = await recordBusy(t, 500);
  await assert.rejects(recording, { code: 'RECORDING_BUSY' });
  assert.deepEqual(ended, []);
});
