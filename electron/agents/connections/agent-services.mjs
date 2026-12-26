// @ts-check
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { claudeProfiles } from '../../../src/contexts/agents/infrastructure/claude-profiles.mjs';
import { readDeviceEvidence } from '../../../src/contexts/devices/infrastructure/screen/evidence/device-evidence.mjs';
import { onDevice } from '../../../src/contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { createDeviceWatch } from '../../../src/contexts/devices/infrastructure/inventory/watch/device-watch.mjs';
import { signingTeams } from '../../../src/contexts/devices/infrastructure/ios/device/signing/team-certificates.mjs';
import { androidTool } from '../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../access/checks/run-text.mjs';
import { androidIdentity, createAgentAccess, createIphoneReader } from '../access/report/agent-access.mjs';
import { ANDROID_IDENTITY_COMMAND } from '../access/report/agent-access.constants.mjs';
import { createAgentConnections } from './agent-connections.mjs';
import { resolveAgentTarget } from '../target/agent-target.mjs';
import { createCopilotoInstall } from '../copiloto/copiloto-install.mjs';

/**
 * Everything of the Agents tab that lives on the window's side: the connection to Claude, the Copiloto, and what each phone still needs to be controlled.
 * @param {{ root: string, dataDir: string, appPath?: string, openSettings: (url: string) => unknown, screenStatus: () => string, lookWireless?: () => Promise<any> }} deps
 */
export function createAgentServices({ root, dataDir, appPath, openSettings, screenStatus, lookWireless }) {
  /** @type {Promise<any> | undefined} */
  let targetPromise;
  const target = () => targetPromise ??= resolveAgentTarget({ dataDir, appPath }).catch(error => { targetPromise = undefined; throw error; });
  const profiles = () => claudeProfiles(dataDir);
  const adb = () => androidTool('adb').catch(() => null);
  const bootedSimulators = async () => {
    const text = await run('/usr/bin/xcrun', ['simctl', 'list', 'devices', 'booted', '--json']);
    return text ? Object.values(JSON.parse(text).devices ?? {}).flat().map(device => device.udid).sort() : null;
  };
  /** @type {ReturnType<typeof createDeviceWatch>} */
  const devices = createDeviceWatch({ adb, simulators: bootedSimulators, wireless: lookWireless,
    iphones: createIphoneReader(run, { onChange: () => { if (devices.watching()) void devices.refresh(); } }),
    identity: async (/** @type {string} */ serial) => { const file = await adb(); return file ? androidIdentity(await run(file, [...onDevice(serial), 'shell', ANDROID_IDENTITY_COMMAND], 10_000)) : null; } });
  const mac = process.platform === 'darwin';
  return {
    devices,
    connections: createAgentConnections({ target, profiles }),
    copiloto: createCopilotoInstall({ source: path.join(root, 'copiloto'), dataDir, version: JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version, target, profiles }),
    access: createAgentAccess({ watch: devices, openSettings, evidence: () => readDeviceEvidence(dataDir),
      signingTeam: async () => mac ? (await signingTeams()).length > 0 : undefined,
      screenRecording: () => { const status = mac ? screenStatus() : 'unknown'; return status === 'unknown' ? undefined : status === 'granted'; } }),
  };
}
