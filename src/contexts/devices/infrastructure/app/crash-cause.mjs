import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidCrashCause } from '../android/adb/android.mjs';
import { run } from '../connection/command/device-command.mjs';
import { isPhysicalIos } from '../ios/device/devicectl/physical-iphone.mjs';
import { onDevice } from '../android/adb/adb-address.mjs';

/** Why the app just closed, as the platform recorded it; undefined when nothing was recorded (an iPhone keeps its crash reports on the device). */
export async function crashCause(platform, device, appId, { since = Date.now() - 120000, reports = path.join(homedir(), 'Library/Logs/DiagnosticReports') } = {}) {
  try {
    if (platform === 'android') return androidCrashCause(await run(await androidTool('adb'), [...onDevice(device), 'logcat', '-b', 'crash', '-d', '-t', '400'], 10000), appId);
    if (isPhysicalIos(device)) return undefined;
    const recent = [];
    for (const name of (await readdir(reports)).filter(name => name.endsWith('.ips'))) {
      const [header, ...body] = (await readFile(path.join(reports, name), 'utf8')).split('\n');
      if (JSON.parse(header).bundleID !== appId) continue;
      const report = JSON.parse(body.join('\n'));
      const at = Date.parse(String(report.captureTime ?? '').replace(' ', 'T').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2'));
      if (at >= since) recent.push({ at, report });
    }
    const report = recent.sort((a, b) => b.at - a.at)[0]?.report;
    if (!report) return undefined;
    const said = Object.values(report.asi ?? {}).flat().filter(line => typeof line === 'string');
    return (said.join(' ') || [report.exception?.type, report.exception?.signal, report.termination?.indicator].filter(Boolean).join(' ')).slice(0, 200) || undefined;
  } catch { return undefined; }
}

export const crashed = async (platform, device, appId) => new RunnerError('APP_CRASHED', { cause: await crashCause(platform, device, appId) });
