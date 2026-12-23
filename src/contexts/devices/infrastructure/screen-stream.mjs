import { requireCondition } from '../../../shared/domain/errors.mjs';
import { spawn } from '../../../shared/process/child.mjs';
import { androidTool } from '../../toolchain/infrastructure/android-sdk.mjs';
import { deviceId, run } from './device-command.mjs';
import { adbPhones, onDevice } from './android/adb-address.mjs';

/** Physical screen size in pixels; an override (`wm size 720x1600`) wins because it is what input uses. */
export function parseWmSize(output) {
  const sizes = [...output.matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)].map(([, kind, width, height]) => ({ kind, width: Number(width), height: Number(height) }));
  const size = sizes.find(item => item.kind === 'Override') ?? sizes[0];
  requireCondition(size, 'SCREENSHOT_FAILED');
  return { width: size.width, height: size.height };
}

/**
 * Live Android screen for the Runner window: H.264 (Annex B) from `screenrecord`, which only sends frames
 * when the screen changes; it is restarted when its 3-minute limit ends. iPhone and Simulator stream through WebDriverAgent.
 * `emit` receives { kind: 'meta'|'h264'|'end', ... }; the returned stop() is idempotent.
 */
export async function startScreenStream(platform, device, emit) {
  requireCondition(platform === 'android' && deviceId.test(device), 'SCREENSHOT_FAILED');
  let stopped = false; let child = null;
  const adb = await androidTool('adb');
  const size = parseWmSize(await run(adb, [...onDevice(device), 'shell', 'wm', 'size'], 5000));
  // Encoders reject odd sizes; above 1080 px wide the stream costs more than the panel shows.
  const scale = Math.min(1, 1080 / size.width);
  const even = value => Math.max(2, Math.round(value * scale / 2) * 2);
  const video = { width: even(size.width), height: even(size.height) };
  emit({ kind: 'meta', width: size.width, height: size.height, video, codec: 'h264', interactive: true });
  let failures = 0;
  const spawnRecorder = () => {
    if (stopped) return;
    const started = Date.now();
    child = spawn(adb, [...onDevice(device), 'exec-out', 'screenrecord', '--output-format=h264', '--bit-rate', '4000000',
      '--size', `${video.width}x${video.height}`, '-'], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', data => emit({ kind: 'h264', data }));
    child.once('error', () => {});
    child.once('close', () => {
      if (stopped) return;
      // A recorder that dies at once (device gone, encoder busy) must not respawn forever.
      failures = Date.now() - started < 3000 ? failures + 1 : 0;
      if (failures >= 3) { stopped = true; emit({ kind: 'end', reason: 'SCREEN_STREAM_FAILED' }); return; }
      // The cable was pulled or plugged: the recorder goes on by the way the phone answers now.
      void adbPhones(adb).catch(() => {}).then(() => setTimeout(spawnRecorder, 50));
    });
  };
  spawnRecorder();
  return { stop() { stopped = true; child?.kill(); } };
}
