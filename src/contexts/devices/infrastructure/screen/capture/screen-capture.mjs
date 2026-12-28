import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { exec, spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { isPhysicalIos } from '../../ios/device/devicectl/physical-iphone.mjs';
import { xcrun } from '../../ios/device/devicectl/devicectl.mjs';
import { onDevice } from '../../android/adb/adb-address.mjs';

/** Current device screen as PNG bytes (the Simulator can also give JPEG, cheaper to encode); a physical iPhone gives its own by the cable or Wi-Fi (cable-screen.mjs, wifi-screen.mjs). */
export async function captureScreen(platform, device, type = 'png') {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'SCREENSHOT_FAILED');
  if (platform === 'ios') {
    // Xcode 26 writes "-" as a file named "-" in the cwd instead of stdout: always use a private temporary file.
    const directory = await mkdtemp(path.join(tmpdir(), 'mr-shot-'));
    try {
      const file = path.join(directory, `screen.${type}`);
      await exec(await xcrun(), ['simctl', 'io', device, 'screenshot', `--type=${type}`, file], { timeout: 15000 });
      const png = await readFile(file);
      requireCondition(png.length > 24, 'SCREENSHOT_FAILED');
      return png;
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  const adb = await androidTool('adb');
  return new Promise((resolve, reject) => {
    const child = spawn(adb, [...onDevice(device), 'exec-out', 'screencap', '-p'], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(timer);
      const png = Buffer.concat(chunks);
      code === 0 && png.length > 24 ? resolve(png) : reject(new RunnerError('SCREENSHOT_FAILED'));
    });
  });
}

// A frame drawn before the app paints is one solid color, which deflates to almost nothing.
// shortcut: size heuristic, not pixel analysis; upgrade if a real screen compresses below 1/100 byte per pixel.
export const isBlankPng = png => png.length < png.readUInt32BE(16) * png.readUInt32BE(20) / 100;

/** The Simulator answers with a black frame until the app has drawn: retry until it has, or hand over the last frame at the limit. */
export async function captureRenderedScreen(platform, device, { intervalMs = 1000, limitMs = 10000 } = {}) {
  let png = await captureScreen(platform, device);
  for (const end = Date.now() + limitMs; platform === 'ios' && isBlankPng(png) && Date.now() < end;) {
    await delay(intervalMs);
    png = await captureScreen(platform, device);
  }
  return png;
}

/** PNG screenshot of the device screen, written to `file`. */
export async function screenshot(platform, device, file) {
  await writeFile(file, await captureScreen(platform, device), { mode: 0o600 });
}
