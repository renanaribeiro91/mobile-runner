import { readFile } from 'node:fs/promises';
import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { isBlankPng } from '../../../../devices/infrastructure/screen/screen-capture.mjs';
import { LIVE_RELOAD_CODES } from '../../../../source/domain/live-reload.constants.mjs';
import { sessionLogStore } from '../../../../observation/infrastructure/logs/storage/shared-log-stores.mjs';
import { APP_STATUS_NOTICES } from '../../../domain/app-status.constants.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/session-states.mjs';

// A WebView paints a blank frame first: wait for a frame that is not blank and holds steady between two captures.
// shortcut: size heuristic (`isBlankPng`), not pixel analysis; upgrade if a splash is larger than 1/100 byte per pixel and the app takes long behind it.
export async function captureRendered(take, signal, { intervalMs = 3000, limitMs = 90000 } = {}) {
  let previous;
  for (const end = Date.now() + limitMs; Date.now() < end && !signal?.aborted;) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const png = await take().catch(() => null);
    if (!png) return false;
    const size = png.length < 24 || isBlankPng(png) ? undefined : png.length;
    if (size !== undefined && previous !== undefined && Math.abs(size - previous) <= previous * 0.02) return true;
    previous = size;
  }
  return false;
}

/** What happens to the app while the session runs: closed, page gone, late first screen, device back. */
export function createAppWatch({ devices, firstScreenLimitMs, firstScreenWatchMs, onDeviceBack, pageStoppedMs, persistExtra, phase, renderCheck, reverseKeepMs = 5000 }) {
  async function reportAppStatus(entry, status) {
    const [severity, code] = APP_STATUS_NOTICES[status];
    const back = status === 'OPEN' && entry.state.appStatus === 'DEVICE_LOST';
    await persistExtra(entry, { appStatus: status });
    await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity, code, message: errorMessages[code], ts: new Date().toISOString() }).catch(() => {});
    if (back) await deviceBack(entry);
  }

  /** A route over `adb reverse` dies with the connection (cable, emulator restart, wireless debugging): each one the session holds is applied again, which is the only way the app reaches this Mac after a reconnect. */
  async function reverse(entry, deviceId, port) {
    const undo = await devices.reversePort(deviceId, port);
    (entry.reversed ??= new Map()).set(port, deviceId);
    entry.reverseKeeper ??= setInterval(() => void keepReversed(entry).catch(() => {}), reverseKeepMs).unref();
    return async () => {
      entry.reversed?.delete(port);
      if (!entry.reversed?.size) { clearInterval(entry.reverseKeeper); entry.reverseKeeper = null; }
      await undo();
    };
  }

  /** A connection that blinked for less than the app's monitor sees drops the routes and tells nobody: the ones missing are put back. */
  async function keepReversed(entry) {
    for (const deviceId of new Set(entry.reversed.values())) {
      const open = await devices.reversedPorts?.(deviceId);
      if (!open) continue;
      for (const [port, id] of entry.reversed) if (id === deviceId && !open.includes(port)) await devices.reversePort(deviceId, port);
    }
  }

  async function deviceBack(entry) {
    for (const [port, deviceId] of entry.reversed ?? []) await devices.reversePort(deviceId, port).catch(() => {});
    await Promise.resolve(onDeviceBack(entry.id)).catch(() => {});
  }

  // The app's process runs but its page is gone (WebContent or WebView ended): a reload or a navigation brings the page back within moments, so only a loss that lasts says "stopped".
  function notePage(entry, attached, appRuns) {
    clearTimeout(entry.pageLostTimer); entry.pageLostTimer = null;
    if (attached) { if (entry.state.appStatus === 'PAGE_STOPPED') void reportAppStatus(entry, 'OPEN'); return; }
    entry.pageLostTimer = setTimeout(async () => {
      entry.pageLostTimer = null;
      if (entry.stopRequested || !isRunning(entry.state) || entry.state.appStatus !== 'OPEN') return;
      if ((await appRuns().catch(() => undefined)) === true) await reportAppStatus(entry, 'PAGE_STOPPED');
    }, pageStoppedMs);
    entry.pageLostTimer.unref?.();
  }

  // Never silent: an app that takes long to ask for its first screen is waited for, and one that never does is said with the last thing it logged, the likeliest reason. It may still ask later, and the session says so at once.
  function watchLateFirstScreen(entry, deadlineAt) {
    let said = false;
    entry.firstScreenTimer = setInterval(async () => {
      if (entry.stopRequested || !entry.liveProxy) { clearInterval(entry.firstScreenTimer); return; }
      const requests = entry.liveProxy.requests();
      if (!requests) {
        if (said || Date.now() - deadlineAt < firstScreenLimitMs) return;
        said = true;
        await persistExtra(entry, { liveIssue: LIVE_RELOAD_CODES.noFirstScreen });
        await phase(entry, 'APP_FIRST_SCREEN_TIMEOUT', `${errorMessages.APP_FIRST_SCREEN_TIMEOUT}${entry.lastConsoleError ? ` Último erro do console: ${entry.lastConsoleError}` : ''}`, 'warn').catch(() => {});
        return;
      }
      clearInterval(entry.firstScreenTimer);
      await persistExtra(entry, { deviceRequests: requests, deviceLastRequestAt: entry.liveProxy.lastRequestAt() });
      await phase(entry, 'APP_FIRST_SCREEN_LATE', `O app pediu a primeira tela ${Math.max(1, Math.round((Date.now() - deadlineAt) / 1000))} s depois do esperado. O Live Reload está funcionando.`, 'info').catch(() => {});
    }, firstScreenWatchMs);
    entry.firstScreenTimer.unref?.();
  }

  /** What the app drew, looked at after it opened: the screen is the proof of a boot that failed (a capture that stays blank). A console error alone says nothing of it, and a device that cannot be captured proves nothing. */
  async function checkScreen(entry, intent, target, screen, signal) {
    let readable = false;
    const captured = await captureRendered(() => devices.screenshot(intent.platform, target.id, screen).then(() => readFile(screen)).then(png => { readable = true; return png; }), signal, renderCheck);
    if (signal.aborted || !isRunning(entry.state)) return;
    if (captured) await persistExtra(entry, { screenshot: screen });
    else if (readable) await phase(entry, 'APP_SCREEN_NOT_RENDERED', `${errorMessages.APP_SCREEN_NOT_RENDERED}${entry.lastConsoleCause ? ` Último erro do console: ${entry.lastConsoleCause}.` : ''}`, 'warn');
  }

  return { checkScreen, reportAppStatus, reverse, deviceBack, notePage, watchLateFirstScreen };
}
