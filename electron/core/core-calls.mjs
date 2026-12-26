// @ts-check
import path from 'node:path';
import { VIDEO } from './core-calls.constants.mjs';

/**
 * The calls of the screen the core answers, and what only the window can do with the answer: open the folder, keep the display on, let a shared address open.
 * @param {{ window: () => any, shell: any, core: ReturnType<typeof import('./core-process.mjs').createCoreProcess>, shares: ReturnType<typeof import('../sharing/active-shares.mjs').createActiveShares>, displayLock: ReturnType<typeof import('../power/wake-lock.mjs').createWakeLock> }} deps
 */
export function createCoreCalls({ window, shell, core, shares, displayLock }) {
  // While it records, the window keeps painting even covered or minimized: a video never freezes on the last picture.
  const throttle = (/** @type {boolean} */ on) => { const open = window(); if (open && !open.isDestroyed()) open.webContents.setBackgroundThrottling(on); };
  /** @type {Record<string, (payload: any, result: any) => unknown>} */
  const after = {
    'recording.check': (_payload, result) => { throttle(false); return result; },
    'recording.append': (payload, result) => { if (VIDEO.includes(payload.extension)) throttle(false); return result; },
    'recording.save': (_payload, { file, steps }) => ({ name: path.basename(file), folder: path.dirname(file), file, ...(steps ? { steps: path.basename(steps) } : {}) }),
    'device.stream': (payload, result) => { if (payload.deviceId) displayLock.note({ id: payload.deviceId, state: result.streaming ? 'RUNNING' : 'STOPPED' }); return result; },
    // The core resolves the path inside the data folder; only the window may open Finder.
    'files.reveal': (_payload, result) => { shell.showItemInFolder(result.path); return { revealed: true }; },
    'artifact.reveal': (_payload, result) => { shell.showItemInFolder(result.file); return { revealed: true }; },
  };
  return async function call(/** @type {string} */ channel, /** @type {any} */ payload) {
    const id = payload?.sessionId;
    if (core.current() && !core.leaving() && (channel === 'session.share' || channel === 'session.stop')) shares.revoke(id);
    const version = shares.version(id);
    try {
      const result = await core.request(channel, payload);
      if (channel === 'session.share') shares.accept(id, version, result);
      return Object.hasOwn(after, channel) ? after[channel](payload, result) : result;
    } finally { if (channel === 'recording.save' && VIDEO.includes(payload.extension)) throttle(true); }
  };
}
