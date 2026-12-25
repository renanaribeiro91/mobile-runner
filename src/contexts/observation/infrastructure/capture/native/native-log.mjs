// @ts-check
import { exec, spawn as nodeSpawn } from '../../../../../shared/process/execution/child.mjs';
import { appPid } from '../../../../devices/infrastructure/android/app/android-app.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/resolve-binary.mjs';
import { onDevice } from '../../../../devices/infrastructure/android/adb/adb-address.mjs';

const FLUSH_MS = 300;
/** The store takes batches of this many events at most, so a burst goes in several calls and loses nothing. */
const BATCH = 500;
const ANDROID_LEVELS = { V: 'trace', D: 'debug', I: 'info', W: 'warn', E: 'error', F: 'fatal', A: 'fatal' };
const APPLE_LEVELS = { Debug: 'debug', Info: 'info', Default: 'info', Error: 'error', Fault: 'fatal' };
/** The operating system's own words in the app's process: a library of the system image (WebKit, Security, CoreFoundation, containers), at info or debug. Kept, as `trace`, below what the logs show by default. */
const APPLE_SYSTEM_SENDER = /(?:^|\/RuntimeRoot)\/(?:System|usr)\//;
const ANDROID_SYSTEM_TAG = /^(?:ActivityThread|Choreographer|OpenGLRenderer|HWUI|libEGL|EGL_emulation|Adreno\w*|ViewRootImpl\S*|InputMethodManager|InsetsController|SurfaceView\S*|WindowManager|AssistStructure|ImeTracker|BLASTBufferQueue|Gralloc\S*|Mali\w*|cr_\w+|chromium|WebViewFactory|WebViewChromium\S*|ziparchive|libc|System|zygote\w*|Process|AudioTrack|MediaCodec|SurfaceControl|ProfileInstaller|nativeloader)$/;
export const PHYSICAL_IPHONE_NOTE = 'O Runner não lê o log do sistema de um iPhone conectado ao Mac. Console e rede do app continuam aparecendo; o log do sistema só existe no Simulador e no Android.';

/** One line of `adb logcat -v epoch` ("1733300000.123  4321  4321 E Tag: message"): time, level and text. @param {string} line @returns {{ ts?: string, level: string, text: string }} */
export function androidLine(line) {
  const found = line.match(/^(\d{9,}\.\d+)\s+\d+\s+\d+\s+([VDIWEFA])\s+(.*)$/);
  if (!found) return { level: 'info', text: line };
  const level = ANDROID_LEVELS[/** @type {keyof typeof ANDROID_LEVELS} */ (found[2])];
  const system = ['trace', 'debug', 'info'].includes(level) && ANDROID_SYSTEM_TAG.test(/^([^:]+?)\s*:/.exec(found[3])?.[1] ?? '');
  return { ts: new Date(Number(found[1]) * 1000).toISOString(), level: system ? 'trace' : level, text: found[3] };
}
/** One line of `log stream --style ndjson` (a JSON object with `timestamp`, `messageType`, `subsystem`, `eventMessage`). @param {string} line @returns {{ ts?: string, level: string, text: string }} */
export function appleLine(line) {
  try {
    const entry = JSON.parse(line);
    // Activities and signposts (UIKit's "send gesture actions" of the automation) are traces of the system, not lines the app wrote.
    if (typeof entry.eventMessage !== 'string' || (entry.eventType && entry.eventType !== 'logEvent')) return { level: 'info', text: '' };
    const stamp = String(entry.timestamp ?? '').replace(' ', 'T').replace(/(\.\d{3})\d*/, '$1').replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
    const time = Date.parse(stamp);
    const level = APPLE_LEVELS[/** @type {keyof typeof APPLE_LEVELS} */ (entry.messageType)] ?? 'info';
    const system = ['debug', 'info'].includes(level) && (APPLE_SYSTEM_SENDER.test(String(entry.senderImagePath ?? '')) || /^com\.apple\./.test(String(entry.subsystem ?? '')));
    return { ...(Number.isNaN(time) ? {} : { ts: new Date(time).toISOString() }), level: system ? 'trace' : level, text: `${entry.subsystem ? `[${entry.subsystem}] ` : ''}${entry.eventMessage}` };
  } catch { return { level: 'info', text: '' }; }
}

/** The executable name of an app installed in a Simulator, to filter the system log by process. @param {string} xcrun @param {string} udid @param {string} bundleId */
async function simulatorExecutable(xcrun, udid, bundleId) {
  try {
    const { stdout } = await exec(xcrun, ['simctl', 'get_app_container', udid, bundleId, 'app'], { timeout: 10000 });
    const plist = `${stdout.trim()}/Info.plist`;
    const { stdout: name } = await exec(await resolveBinary('plutil'), ['-extract', 'CFBundleExecutable', 'raw', plist], { timeout: 10000 });
    return name.trim() || undefined;
  } catch { return undefined; }
}

/**
 * The device's own log, filtered to the app, as the "Nativo" origin of the session logs: logcat of the app's process on Android (the pid is looked up again when the app
 * restarts) and the Simulator's unified log for the app's process. A physical iPhone has no such stream in the Runner: it says so once, in the logs.
 * Only what the app writes (its process, never the Apple subsystems), info and above by default (debug only when asked for with `debug`). What the system's libraries say inside that process is recorded as `trace`: kept, and shown only on request. `stop()` ends the stream.
 * @param {{ platform: 'android' | 'ios', device: string, appId: string, simulator?: boolean, record(events: object[]): void, signal?: AbortSignal,
 *   spawn?: typeof nodeSpawn, adb?: () => Promise<string>, pidOf?: (adb: string, device: string, appId: string) => Promise<string>, xcrun?: () => Promise<string>,
 *   executableOf?: (xcrun: string, udid: string, bundleId: string) => Promise<string | undefined>, retryMs?: number, debug?: boolean }} options
 */
export function startNativeLog({ platform, device, appId, simulator = false, record, signal, spawn = nodeSpawn, adb = () => androidTool('adb'), pidOf = appPid, xcrun = () => resolveBinary('xcrun'),
  executableOf = simulatorExecutable, retryMs = 2000, debug = false }) {
  if (platform === 'ios' && !simulator) { record([{ kind: 'native', platform: 'ios', level: 'info', text: PHYSICAL_IPHONE_NOTE }]); return { async stop() {} }; }
  let stopped = false;
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let child;
  const pending = /** @type {object[]} */ ([]);
  // Nothing is dropped: the source is already filtered to what the app writes, and a burst goes to the store in batches.
  // The timer exists only while lines wait: a silent app wakes nothing.
  let timer;
  const flush = () => { clearTimeout(timer); timer = undefined; while (pending.length) record(pending.splice(0, BATCH)); };
  const push = (/** @type {{ ts?: string, level: string, text: string }} */ { ts, level, text }) => {
    if (!text.trim()) return;
    pending.push({ kind: 'native', platform, level, text, ...(ts ? { ts } : {}) });
    if (pending.length >= BATCH) flush();
    else if (!timer) timer = setTimeout(flush, FLUSH_MS);
  };
  const stream = (/** @type {string} */ file, /** @type {string[]} */ args, /** @type {(line: string) => { ts?: string, level: string, text: string }} */ parse) => new Promise(resolve => {
    // stop() may have come while the pid or the executable was being looked up: nothing is started after it.
    if (stopped) { resolve(undefined); return; }
    child = spawn(file, args, { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    let tail = '';
    child.stdout?.on('data', chunk => { const lines = (tail + chunk).split('\n'); tail = lines.pop() ?? ''; for (const line of lines) push(parse(line.replace(/\r$/, ''))); });
    child.once('error', () => resolve(undefined));
    child.once('close', () => resolve(undefined));
  });
  /** @type {(() => void) | undefined} */
  let wake;
  const wait = () => new Promise(resolve => { const timeout = setTimeout(resolve, retryMs); wake = () => { clearTimeout(timeout); resolve(undefined); }; });
  const run = (async () => {
    try {
      if (platform === 'android') {
        const tool = await adb();
        while (!stopped) {
          const pid = await pidOf(tool, device, appId).catch(() => '');
          if (pid && !stopped) await stream(tool, [...onDevice(device), 'logcat', '-v', 'epoch', '-T', '1', ...String(pid).split(/\s+/).map(one => `--pid=${one}`), debug ? '*:V' : '*:I'], androidLine);
          if (!stopped) await wait();
        }
      } else {
        const tool = await xcrun();
        while (!stopped) {
          const executable = await executableOf(tool, device, appId);
          if (stopped) break;
          const predicate = executable ? `process == "${executable.replace(/"/g, '')}" AND NOT (subsystem BEGINSWITH "com.apple.")` : `subsystem == "${appId.replace(/"/g, '')}"`;
          await stream(tool, ['simctl', 'spawn', device, 'log', 'stream', '--style', 'ndjson', '--level', debug ? 'debug' : 'info', '--predicate', predicate], appleLine);
          if (!stopped) await wait();
        }
      }
    } catch { /* no adb or xcrun on this machine: nothing to stream */ }
  })();
  const stop = async () => { stopped = true; wake?.(); child?.kill(); await run; flush(); };
  signal?.addEventListener('abort', () => { void stop(); }, { once: true });
  return { stop };
}
