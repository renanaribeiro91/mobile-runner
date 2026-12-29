// @ts-check
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { adbPhones, onDevice, reconnectWireless, wirelessSerial } from '../../android/adb/adb-address.mjs';
import { startPhoneServer, vendoredServer } from '../../android/server/phone-server.mjs';
import { keepAwake } from './keep-awake.mjs';
import { createVideoPackets } from './video-packets.mjs';
import { QUALITIES, QUICK_ENCODER, PLAIN_ENCODER, LATE_MS, LATE_FOR_MS, BETTER_AFTER_MS, SILENT_MS, ANSWER_MS, WORKED_MS, TRIES, AGAIN_MS } from './screen-stream.constants.mjs';

/** Physical screen size in pixels; an override (`wm size 720x1600`) wins because it is what input uses. */
export function parseWmSize(/** @type {string} */ output) {
  const sizes = [...output.matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)].map(([, kind, width, height]) => ({ kind, width: Number(width), height: Number(height) }));
  const size = sizes.find(item => item.kind === 'Override') ?? sizes[0];
  requireCondition(size, 'SCREENSHOT_FAILED');
  return { width: size.width, height: size.height };
}

/** @typedef {{ width: number, height: number }} Size */
const videoOptions = (/** @type {typeof QUALITIES[number]} */ { size, bits, fps }, /** @type {string} */ encoder) => ['video=true', 'control=false', `max_size=${size}`, `video_bit_rate=${bits}`, `max_fps=${fps}`, `video_codec_options=${encoder}`];
/** The screen's size in the position the video shows it: `wm size` always answers standing up. @param {Size} screen @param {Size} video */
const turned = (screen, video) => (screen.width > screen.height) === (video.width > video.height) ? screen : { width: screen.height, height: screen.width };

/**
 * Live Android screen for the Runner window: H.264 from the server the Runner puts on the phone for touch (scrcpy's), one whole picture at a time. It is the only home of keeping that video alive:
 * a connection that drops is opened again and the video goes on, one that fell behind starts again lighter and goes back up when it can, the phone's Wi-Fi is kept awake, and a phone that went silent is asked whether it is still there. iPhone and Simulator have their own sources.
 * `emit` receives { kind: 'meta'|'video'|'end', ... }; the returned stop() is idempotent.
 * @param {string} platform @param {string} device @param {(frame: any) => void} emit
 * @param {{ exec?: typeof run, start?: typeof spawn, tool?: typeof androidTool, connect?: typeof net.connect, server?: typeof vendoredServer, now?: () => number }} [deps]
 */
export async function startScreenStream(platform, device, emit, { exec = run, start = spawn, tool = androidTool, connect = net.connect, server = vendoredServer, now = Date.now } = {}) {
  requireCondition(platform === 'android' && deviceId.test(device), 'SCREENSHOT_FAILED');
  const adb = await tool('adb');
  const ask = (/** @type {string[]} */ args, timeoutMs = 10000) => exec(adb, [...onDevice(device), ...args], timeoutMs);
  let stopped = false, quality = 0, best = 0, patience = BETTER_AFTER_MS, way = '', encoder = QUICK_ENCODER, end = () => {};

  /** Shows the phone until its video ends; how long it was seen. */
  async function show() {
    // Another way to the phone (the cable, the Wi-Fi) starts from its own best quality.
    if (way !== onDevice(device)[1]) { way = onDevice(device)[1]; best = wirelessSerial(way) ? 1 : 0; quality = best; patience = BETTER_AFTER_MS; }
    let first = 0, heardAt = now(), quickest = Infinity, lateSince = 0, ended = false;
    /** @type {Size | undefined} */
    let video;
    const size = ask(['shell', 'wm', 'size'], 5000).then(parseWmSize);
    size.catch(() => {});
    const over = new Promise(resolve => { end = () => resolve(undefined); });
    const read = createVideoPackets({
      onSize: found => {
        video = found;
        void size.then(screen => { if (!stopped && video === found) emit({ kind: 'meta', ...turned(screen, found), video: found, codec: 'video', interactive: true }); }, () => end());
      },
      onPicture: ({ key, at, data }) => {
        // The rest of the queue that ended this video says nothing new.
        if (stopped || ended) return;
        first ||= now();
        emit({ kind: 'video', key, data });
        const took = now() - at;
        quickest = Math.min(quickest, took);
        lateSince = took - quickest > LATE_MS ? lateSince || now() : 0;
        if (lateSince && now() - lateSince > LATE_FOR_MS) { ended = true; quality = Math.min(quality + 1, QUALITIES.length - 1); patience *= 2; end(); }
      },
    });
    const rest = wirelessSerial(way) ? keepAwake(adb, onDevice(device), start) : () => {};
    const held = await startPhoneServer({ options: videoOptions(QUALITIES[quality], encoder), adb: async () => adb, exec: ask, device, server, spawnProcess: start, connect, sleep: delay,
      onData: data => { heardAt = now(); try { read(data); } catch { end(); } }, closed: () => stopped, onHeld: () => {}, onGone: () => { ended = true; end(); } }).catch(error => { rest(); throw error; });
    void (async () => {
      while (!ended && !stopped) {
        await delay(SILENT_MS, undefined, { ref: false });
        if (ended || stopped || now() - heardAt < SILENT_MS) continue;
        if (await ask(['shell', 'true'], ANSWER_MS).then(() => true, () => false)) {
          if (!ended && !stopped && quality > best && first && now() - first > patience && now() - heardAt > SILENT_MS) { quality--; end(); }
          continue;
        }
        // adb still believes in a connection that no longer answers: only a new one brings the phone back.
        if (!ended && !stopped && now() - heardAt > SILENT_MS) { await ask(['reconnect'], ANSWER_MS).catch(() => {}); end(); }
      }
    })();
    if (stopped || ended) end();
    await over;
    ended = true;
    rest();
    held.socket.destroy(); held.child.kill();
    void ask(['forward', '--remove', `tcp:${held.port}`], 5000).catch(() => {});
    return first ? now() - first : 0;
  }

  void (async () => {
    for (let failures = 0; !stopped;) {
      const seen = await show().catch(() => 0);
      if (stopped) return;
      failures = seen >= WORKED_MS ? 0 : failures + 1;
      if (failures >= TRIES) { stopped = true; emit({ kind: 'end', reason: 'SCREEN_STREAM_FAILED' }); return; }
      // The cable was pulled or plugged, or the Wi-Fi dropped: the video goes on by the way the phone answers now.
      const phones = await adbPhones(adb, exec).catch(() => []);
      if (!phones.some(phone => phone.id === device && phone.attached)) await reconnectWireless(adb, device, exec).catch(() => false);
      // No picture from a phone that is still there: its encoder may refuse the quick options.
      else if (!seen) encoder = PLAIN_ENCODER;
      await delay(AGAIN_MS, undefined, { ref: false });
    }
  })();
  return { stop() { stopped = true; end(); } };
}
