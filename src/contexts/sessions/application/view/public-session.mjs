import path from 'node:path';
import { isPhysicalIos } from '../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { liveReloadOf } from '../../../source/domain/live-reload/live-reload.mjs';

/** What the window and the agent receive of a session: no path of this machine beyond the project's folder, no owner of processes. `updatedAt` tells the window that what it shows changed. */
export const publicSession = session => ({ ...Object.fromEntries(
  ['id', 'state', 'status', 'sequence', 'deviceRequests', 'deviceLastRequestAt', 'remoteRequests', 'createdAt', 'updatedAt', 'repositoryId', 'stage', 'stageName', 'platform', 'variant', 'commitSha', 'commit', 'readiness', 'appReady', 'appInspector', 'appStatus', 'cleanup', 'port', 'pid', 'planDigest', 'links', 'sourceMode', 'ref', 'appVersion', 'sourcePath']
    .filter(key => session[key] !== undefined).map(key => [key, session[key]]),
), ...(/^[A-Z][A-Z0-9_]{2,100}$/.test(session.reason ?? '') ? { reason: session.reason } : {}),
  ...(typeof session.reasonDetail === 'string' ? { reasonDetail: session.reasonDetail.slice(0, 200) } : {}),
  ...(liveReloadOf(session) ? { liveReload: liveReloadOf(session) } : {}),
  ...(Array.isArray(session.appWarnings) ? { appWarnings: session.appWarnings.length } : {}),
  ...(session.artifact ? { artifact: { name: path.basename(session.artifact.file), kind: session.artifact.kind, sha256: session.artifact.sha256,
    bytes: session.artifact.bytes, appId: session.artifact.appId, signature: session.artifact.signature } } : {}),
  ...(session.device?.name ? { device: session.device.name } : {}), ...(session.device?.os ? { deviceOs: session.device.os } : {}), ...(session.device?.profile ? { deviceProfile: session.device.profile } : {}), ...(session.screenshot ? { hasScreenshot: true } : {}),
  // Every device is shown and touched inside the window: Android through adb, iPhone and Simulator through WebDriverAgent.
  ...(session.device?.id ? { screen: 'interactive' } : {}),
  ...(session.device?.id?.startsWith('emulator-') ? { emulator: true } : {}),
  ...(session.platform === 'ios' && session.device?.id && !isPhysicalIos(session.device.id) ? { simulator: true } : {}),
  // Only loopback dev-server URLs reach the renderer.
  ...Object.fromEntries(['serverUrl', 'remoteUrl'].filter(key => /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}(\/[\w.~%/-]*)?$/.test(session[key] ?? ''))
    .map(key => [key, session[key]])) });
