import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { isPhysicalIos } from '../../ios/device/devicectl/physical-iphone.mjs';
import { xcrun } from '../../ios/device/devicectl/devicectl.mjs';
import { onDevice } from '../../android/adb/adb-address.mjs';
import { RECORD_PART_SECONDS, PULL_MS, PULL_TRIES } from './screen-recording.constants.mjs';

/**
 * Video of the device screen. Android's `screenrecord` stops after 3 minutes, so it records in parts and
 * stop() pulls them and joins them with ffmpeg when it exists; without ffmpeg the parts are returned as they are.
 * The Simulator records straight to `file`. stop() resolves with the files written (empty when nothing was recorded) and says where the parts it could not copy are.
 */
export async function startRecording(platform, device, file, { exec = run, start = spawn, tool = androidTool } = {}) {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'CAPTURE_UNSUPPORTED');
  if (platform === 'ios') {
    const child = start(await xcrun(), ['simctl', 'io', device, 'recordVideo', '--codec=h264', '--force', file], { shell: false, stdio: 'ignore' });
    const closed = new Promise(resolve => { child.once('close', resolve); child.once('error', resolve); });
    return { async stop() {
      // SIGINT lets simctl finish the mp4 container; a kill would leave it unreadable.
      child.kill('SIGINT');
      await Promise.race([closed, delay(15000).then(() => child.kill())]);
      return await readFile(file).then(() => [file], () => []);
    } };
  }
  const adb = await tool('adb');
  const stamp = Date.now();
  const remote = index => `/sdcard/mr-rec-${stamp}-${index}.mp4`;
  let stopped = false, child = null, parts = 0, failures = 0, running = Promise.resolve();
  const spawnPart = () => {
    if (stopped) return;
    const started = Date.now();
    const index = ++parts;
    child = start(adb, [...onDevice(device), 'shell', 'screenrecord', '--time-limit', String(RECORD_PART_SECONDS), '--bit-rate', '6000000', remote(index)], { shell: false, stdio: 'ignore' });
    running = new Promise(resolve => {
      child.once('error', resolve);
      child.once('close', () => {
        resolve();
        if (stopped) return;
        failures = Date.now() - started < 3000 ? failures + 1 : 0;
        if (failures < 3) spawnPart();
      });
    });
  };
  /** Copies one part here; one that could not be copied stays on the phone, the only place that has it. */
  async function pullPart(from, local) {
    // Named as a video only when whole: a Runner that closes in the middle never leaves a broken one.
    const arriving = `${local}.part`;
    for (let count = 0; count < PULL_TRIES; count += 1) {
      try { await exec(adb, [...onDevice(device), 'pull', from, arriving], PULL_MS); await rename(arriving, local); return true; } catch { await rm(arriving, { force: true }); }
    }
    return false;
  }
  spawnPart();
  return { async stop() {
    stopped = true;
    await exec(adb, [...onDevice(device), 'shell', 'pkill', '-2', 'screenrecord'], 5000).catch(() => {});
    await Promise.race([running, delay(15000).then(() => child?.kill())]);
    const pulled = [], left = [];
    for (let index = 1; index <= parts; index += 1) {
      const local = parts === 1 ? file : file.replace(/\.mp4$/, `-p${index}.mp4`);
      if (!await pullPart(remote(index), local)) { left.push(remote(index)); continue; }
      pulled.push(local);
      await exec(adb, [...onDevice(device), 'shell', 'rm', '-f', remote(index)], 5000).catch(() => {});
    }
    if (left.length) throw new RunnerError('RECORDING_LEFT_ON_PHONE', { place: left.join(', ') });
    if (pulled.length < 2) return pulled;
    const ffmpeg = await resolveBinary('ffmpeg').catch(() => null);
    if (!ffmpeg) return pulled;
    const list = `${file}.parts.txt`;
    try {
      await writeFile(list, pulled.map(part => `file '${part.replace(/'/g, "'\\''")}'`).join('\n'), { mode: 0o600 });
      await exec(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', file], 120000);
      await Promise.all(pulled.map(part => rm(part, { force: true })));
      return [file];
    } catch { return pulled; } finally { await rm(list, { force: true }); }
  } };
}
