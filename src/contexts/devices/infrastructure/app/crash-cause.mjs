import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidCrashCause } from '../android/adb/android.mjs';
import { run } from '../connection/command/device-command.mjs';
import { devicectl } from '../ios/device/devicectl/devicectl.mjs';
import { coreDeviceId, isPhysicalIos } from '../ios/device/devicectl/physical-iphone.mjs';
import { onDevice } from '../android/adb/adb-address.mjs';
import { NO_SCENES, NO_SCENES_CAUSE, REPORT_TRIES, REPORT_WAIT_MS } from './crash-cause.constants.mjs';

/** An Apple crash report (.ips): a line about the app, then the report itself; null when it is another app's or cannot be read. @param {string} text @param {string} appId */
function reportOf(text, appId) {
  const [header, ...body] = text.split('\n');
  try { return JSON.parse(header).bundleID === appId ? JSON.parse(body.join('\n')) : null; } catch { return null; }
}

/** What an Apple crash report says closed the app. */
function appleCause(report) {
  const said = Object.values(report.asi ?? {}).flat().filter(line => typeof line === 'string').join(' ');
  const frames = (report.threads?.[report.faultingThread ?? 0]?.frames ?? []).map(frame => frame.symbol ?? '').join(' ');
  if (NO_SCENES.test(`${said} ${frames}`)) return NO_SCENES_CAUSE;
  return (said || [report.exception?.type, report.exception?.signal, report.termination?.indicator].filter(Boolean).join(' ')).slice(0, 200) || undefined;
}

/** The report the iPhone itself wrote about this app: only files with the app's own name are looked at, and only the newest one is copied, read and thrown away. */
async function iphoneReport(device, appId, { since, ctl, waitMs }) {
  const id = coreDeviceId(device), on = ['--device', id, '--domain-type', 'systemCrashLogs'];
  const url = (await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId])).apps?.[0]?.url;
  if (!url) return null;
  const name = path.posix.basename(decodeURIComponent(new URL(url).pathname), '.app');
  for (let attempt = 0; attempt < REPORT_TRIES; attempt++) {
    if (attempt) await delay(waitMs);
    const { files = [] } = await ctl(['device', 'info', 'files', ...on]);
    const newest = files.filter(file => file.name?.startsWith(`${name}-`) && file.name.endsWith('.ips') && Date.parse(file.metadata?.lastModDate) >= since)
      .sort((a, b) => Date.parse(b.metadata.lastModDate) - Date.parse(a.metadata.lastModDate))[0];
    if (!newest) continue;
    const folder = await mkdtemp(path.join(tmpdir(), 'mr-crash-'));
    try {
      const copy = path.join(folder, 'report.ips');
      await ctl(['device', 'copy', 'from', ...on, '--source', newest.relativePath, '--destination', copy]);
      return reportOf(await readFile(copy, 'utf8'), appId);
    } finally { await rm(folder, { recursive: true, force: true }); }
  }
  return null;
}

/** Why the app just closed, as the platform recorded it; undefined when nothing was recorded. */
export async function crashCause(platform, device, appId, { since = Date.now() - 120000, reports = path.join(homedir(), 'Library/Logs/DiagnosticReports'), ctl = devicectl, waitMs = REPORT_WAIT_MS } = {}) {
  try {
    if (platform === 'android') return androidCrashCause(await run(await androidTool('adb'), [...onDevice(device), 'logcat', '-b', 'crash', '-d', '-t', '400'], 10000), appId);
    if (isPhysicalIos(device)) {
      const report = await iphoneReport(device, appId, { since, ctl, waitMs });
      return report ? appleCause(report) : undefined;
    }
    const recent = [];
    for (const name of (await readdir(reports)).filter(name => name.endsWith('.ips'))) {
      const report = reportOf(await readFile(path.join(reports, name), 'utf8'), appId);
      if (!report) continue;
      const at = Date.parse(String(report.captureTime ?? '').replace(' ', 'T').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2'));
      if (at >= since) recent.push({ at, report });
    }
    const report = recent.sort((a, b) => b.at - a.at)[0]?.report;
    return report ? appleCause(report) : undefined;
  } catch { return undefined; }
}

export const crashed = async (platform, device, appId) => new RunnerError('APP_CRASHED', { cause: await crashCause(platform, device, appId) });
