import { createWindowTasks } from '../../../contexts/agents/application/window-tasks.mjs';
import { createLanBridge } from '../../../contexts/device-route/infrastructure/lan/lan-bridge.mjs';
import { leaveThrough } from '../../../contexts/devices/infrastructure/android/wireless/wifi-way.mjs';
import { createWebCommandBridge } from '../../../contexts/devices/infrastructure/web/operations/web-command-bridge.mjs';
import { createSecretBridge } from '../../../contexts/settings/infrastructure/secrets/secret-bridge.mjs';
import { createApprovals } from '../../../shared/domain/sessions/approvals/approvals.mjs';

/** What the core asks of the window: secrets, the session's browser, the local network, background tasks and the person's yes. */
export function createWindowBridges() {
  /** Tells the window something happened. */
  const emit = (event, payload) => process.parentPort.postMessage({ event, payload });
  const secretBridge = createSecretBridge(process.parentPort);
  const webBridge = createWebCommandBridge(process.parentPort);
  // Connections to devices on the local network leave from main: macOS allows Local Network to the app the person sees in Settings, not to this helper.
  const lanBridge = createLanBridge(process.parentPort);
  leaveThrough(lanBridge);
  const windowTasks = createWindowTasks({ post: payload => emit('window.task', payload) });
  // The Android SDK terms are Google's: the window shows the request and only the person's yes lets an agent's install run sdkmanager --licenses.
  const actionApprovals = createApprovals({ ask: request => emit('device.confirmation', request) });

  return { lanBridge, webBridge, windowTasks, actionApprovals, secretBridge, emit };
}
