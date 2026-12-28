// @ts-check
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { adbRunner } from '../../../../devices/infrastructure/android/adb/adb-devices.mjs';
import { coreDeviceId, isPhysicalIos } from '../../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { devicectl } from '../../../../devices/infrastructure/ios/device/devicectl/devicectl.mjs';
import { simctlRunner } from '../../../../devices/infrastructure/ios/simulator/window/simulator.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidSource, iphoneSource, simulatorSource } from './sql-source.mjs';
import { onDevice } from '../../../../devices/infrastructure/android/adb/adb-address.mjs';
import { MAX_BYTES } from './databases.constants.mjs';

const tooBig = (/** @type {{ main: Buffer, wal?: Buffer }} */ copy) => {
  if (copy.main.length > MAX_BYTES) throw new RunnerError('DATABASE_NOT_READABLE', { reason: 'O banco tem mais de 200 MB: o Runner não o copia inteiro.' });
  return copy;
};

/** Every file below a folder, as relative paths (empty when the folder does not exist). @param {string} directory @returns {Promise<string[]>} */
async function filesBelow(directory) {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.filter(entry => entry.isFile()).map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)));
}

/**
 * Where a session's app keeps its SQLite files: the Android app's `databases` folder (debug builds), the Simulator's container folder, or an iPhone's data
 * container (developer-signed builds). A browser has none: `undefined`, and the panel shows IndexedDB instead.
 * @param {{ platform: string, device?: string, appId?: string }} session
 */
export function databasesFor({ platform, device, appId }) {
  if (platform === 'web' || !device || !appId) return undefined;
  const source = (() => {
    if (platform === 'android') {
      const adb = adbRunner(device);
      const adbBytes = async (/** @type {string[]} */ args) => (await exec(await androidTool('adb'), [...onDevice(device), ...args], { encoding: 'buffer', maxBuffer: MAX_BYTES + 1024 * 1024, timeout: 60000 })).stdout;
      return androidSource({ appId, adb, adbBytes });
    }
    if (isPhysicalIos(device)) {
      const deviceId = coreDeviceId(device);
      return iphoneSource({ deviceId, appId, run: async args => JSON.stringify({ result: await devicectl(['device', ...args]) }),
        readCopy: async args => {
          const directory = await mkdtemp(path.join(tmpdir(), 'mr-db-'));
          try { const file = path.join(directory, 'copy'); await devicectl(['device', ...args, '--destination', file], 120000); return await readFile(file); }
          catch { return undefined; } finally { await rm(directory, { recursive: true, force: true }); }
        } });
    }
    const simctl = simctlRunner(device);
    return simulatorSource({ containerOf: async () => (await simctl('get_app_container', [appId, 'data'])).trim(), listFiles: filesBelow, readFile: file => readFile(file) });
  })();
  return { ...source, read: async (/** @type {string} */ name) => tooBig(await source.read(name)) };
}
