import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { adbPhones, onDevice } from '../../android/adb/adb-address.mjs';
import { LONGEST } from './screen-stream.constants.mjs';

/** Physical screen size in pixels; an override (`wm size 720x1600`) wins because it is what input uses. */
export function parseWmSize(output) {
  const sizes = [...output.matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)].map(([, kind, width, height]) => ({ kind, width: Number(width), height: Number(height) }));
  const size = sizes.find(item => item.kind === 'Override') ?? sizes[0];
  requireCondition(size, 'SCREENSHOT_FAILED');
  return { width: size.width, height: size.height };
}

/** @type {Map<string, number>} The step a phone accepted, so its next picture does not try the refused ones again. */
const accepted = new Map();
/** @type {Map<string, { width: number, height: number }>} The size each phone last had: its video is asked for at once, while the size is asked again. */
const sizes = new Map();
/** Encoders reject odd sizes; above 1080 px wide the stream costs more than the panel shows. */
export function videoSize({ width, height }, longest = Infinity) {
  const scale = Math.min(1, 1080 / Math.min(width, height), longest / Math.max(width, height));
  const even = value => Math.max(2, Math.floor(value * scale / 2) * 2);
  return { width: even(width), height: even(height) };
}

/**
 * Live Android screen for the Runner window: H.264 (Annex B) from `screenrecord`, which only sends frames
 * when the screen changes; it is restarted when its 3-minute limit ends. iPhone and Simulator stream through WebDriverAgent.
 * `emit` receives { kind: 'meta'|'h264'|'end', ... }; the returned stop() is idempotent.
 */
export async function startScreenStream(platform, device, emit, { exec = run, start = spawn, tool = androidTool } = {}) {
  requireCondition(platform === 'android' && deviceId.test(device), 'SCREENSHOT_FAILED');
  let stopped = false; let child = null;
  const adb = await tool('adb');
  const asked = exec(adb, [...onDevice(device), 'shell', 'wm', 'size'], 5000).then(output => { const now = parseWmSize(output); sizes.set(device, now); return now; });
  const last = sizes.get(device);
  let size = last ?? await asked;
  let step = accepted.get(device) ?? 0;
  let video;
  const announce = () => { video = videoSize(size, LONGEST[step]); emit({ kind: 'meta', width: size.width, height: size.height, video, codec: 'h264', interactive: true }); };
  announce();
  let failures = 0;
  const spawnRecorder = () => {
    if (stopped) return;
    const started = Date.now();
    child = start(adb, [...onDevice(device), 'exec-out', 'screenrecord', '--output-format=h264', '--bit-rate', '4000000',
      '--size', `${video.width}x${video.height}`, '-'], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    // A refused size comes as text in the place of the video.
    let refused;
    child.stdout.on('data', data => {
      refused ??= data[0] !== 0;
      if (refused) return;
      accepted.set(device, step);
      emit({ kind: 'h264', data });
    });
    child.once('error', () => {});
    child.once('close', () => {
      if (stopped) return;
      if (refused && step < LONGEST.length - 1) { step++; announce(); spawnRecorder(); return; }
      // A recorder that dies at once (device gone, encoder busy) must not respawn forever.
      failures = Date.now() - started < 3000 ? failures + 1 : 0;
      if (failures >= 3) { stopped = true; emit({ kind: 'end', reason: 'SCREEN_STREAM_FAILED' }); return; }
      // The cable was pulled or plugged: the recorder goes on by the way the phone answers now.
      void adbPhones(adb).catch(() => {}).then(() => setTimeout(spawnRecorder, 50));
    });
  };
  spawnRecorder();
  // Without an answer the recorder itself says whether the phone is there.
  if (last) void asked.then(now => {
    if (stopped || (now.width === last.width && now.height === last.height)) return;
    size = now;
    announce();
    child?.kill();
  }, () => {});
  return { stop() { stopped = true; child?.kill(); } };
}
