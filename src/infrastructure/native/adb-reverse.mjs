// @ts-check
import path from 'node:path';
import { execFile } from '../process/child.mjs';
import { promisify } from 'node:util';
import { requireCondition, RunnerError } from '../../domain/errors.mjs';
import { ownedPath } from '../security/paths.mjs';
import { windowsChildEnv } from '../toolchains.mjs';

const exec = promisify(execFile);
export async function startAndroidReverse({ sessionRoot, device, port }) {
  requireCondition(typeof device === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(device), 'DEVICE_SELECTION_REQUIRED');
  requireCondition(Number.isInteger(port) && port > 0 && port < 65536, 'PORT_INVALID');
  const adb = await ownedPath(sessionRoot, 'workspaces/android-sdk/platform-tools/adb', { existing: true });
  const env = { ...windowsChildEnv(), PATH: [path.dirname(adb), process.env.PATH ?? ''].join(path.delimiter), HOME: sessionRoot, ADB_VENDOR_KEYS: '/dev/null' };
  async function run(args) {
    try {
      const { stdout } = await exec(adb, ['-s', device, ...args], { env, timeout: 10000, maxBuffer: 64 * 1024 });
      return stdout;
    } catch { throw new RunnerError('DEVICE_TRANSPORT_UNAVAILABLE'); }
  }
  const devices = await exec(adb, ['devices'], { env, timeout: 10000, maxBuffer: 64 * 1024 });
  requireCondition(devices.stdout.split('\n').some(line => line.startsWith(device + '\tdevice')), 'DEVICE_NOT_READY');
  const existing = await run(['reverse', '--list']);
  const local = 'tcp:' + port;
  requireCondition(!existing.split('\n').some(line => line.split(/\s+/).includes(local)), 'DEVICE_REVERSE_CONFLICT');
  await run(['reverse', local, local]);
  let removed = false;
  return {
    status: 'ATTACHED',
    device,
    port,
    async stop() {
      if (removed) return;
      removed = true;
      await run(['reverse', '--remove', local]);
    },
  };
}
