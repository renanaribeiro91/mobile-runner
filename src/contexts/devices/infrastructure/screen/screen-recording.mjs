import { readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { spawn } from '../../../../shared/process/execution/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../connection/device-command.mjs';
import { deviceId } from '../connection/device-command.constants.mjs';
import { isPhysicalIos, xcrun } from '../ios/device/devicectl.mjs';
import { onDevice } from '../android/adb/adb-address.mjs';
import { RECORD_PART_SECONDS } from './screen-recording.constants.mjs';

/**
 * Video of the device screen. Android's `screenrecord` stops after 3 minutes, so it records in parts and
 * stop() pulls them and joins them with ffmpeg when it exists; without ffmpeg the parts are returned as they are.
 * The Simulator records straight to `file`. stop() resolves with the files written (empty when nothing was recorded).
 */
export async function startRecording(platform, device, file) {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'CAPTURE_UNSUPPORTED');
  if (platform === 'ios') {
    const child = spawn(await xcrun(), ['simctl', 'io', device, 'recordVideo', '--codec=h264', '--force', file], { shell: false, stdio: 'ignore' });
    const closed = new Promise(resolve => { child.once('close', resolve); child.once('error', resolve); });
    return { async stop() {
      // SIGINT lets simctl finish the mp4 container; a kill would leave it unreadable.
      child.kill('SIGINT');
      await Promise.race([closed, delay(15000).then(() => child.kill())]);
      return await readFile(file).then(() => [file], () => []);
    } };
  }
  const adb = await androidTool('adb');
  const stamp = Date.now();
  const remote = index => `/sdcard/mr-rec-${stamp}-${index}.mp4`;
  let stopped = false, child = null, parts = 0, failures = 0, running = Promise.resolve();
  const spawnPart = () => {
    if (stopped) return;
    const started = Date.now();
    const index = ++parts;
    child = spawn(adb, [...onDevice(device), 'shell', 'screenrecord', '--time-limit', String(RECORD_PART_SECONDS), '--bit-rate', '6000000', remote(index)], { shell: false, stdio: 'ignore' });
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
  spawnPart();
  return { async stop() {
    stopped = true;
    await run(adb, [...onDevice(device), 'shell', 'pkill', '-2', 'screenrecord'], 5000).catch(() => {});
    await Promise.race([running, delay(15000).then(() => child?.kill())]);
    const pulled = [];
    for (let index = 1; index <= parts; index += 1) {
      const local = parts === 1 ? file : file.replace(/\.mp4$/, `-p${index}.mp4`);
      try { await run(adb, [...onDevice(device), 'pull', remote(index), local], 60000); pulled.push(local); } catch { /* a part that never started has nothing to pull */ }
      await run(adb, [...onDevice(device), 'shell', 'rm', '-f', remote(index)], 5000).catch(() => {});
    }
    if (pulled.length < 2) return pulled;
    const ffmpeg = await resolveBinary('ffmpeg').catch(() => null);
    if (!ffmpeg) return pulled;
    const list = `${file}.parts.txt`;
    try {
      await writeFile(list, pulled.map(part => `file '${part.replace(/'/g, "'\\''")}'`).join('\n'), { mode: 0o600 });
      await run(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', file], 120000);
      await Promise.all(pulled.map(part => rm(part, { force: true })));
      return [file];
    } catch { return pulled; } finally { await rm(list, { force: true }); }
  } };
}
