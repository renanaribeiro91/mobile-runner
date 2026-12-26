import { setTimeout as delay } from 'node:timers/promises';
import { run } from '../../connection/command/device-command.mjs';

/** Whether the emulator's default network is validated (Android probes the internet; Capacitor's Network plugin reports "offline" when it is not). */
export const networkValidated = dump => /NetworkAgentInfo\{network\{\d+\}[\s\S]{0,1500}?Capabilities: [^\n]*\bVALIDATED\b/.test(dump);

/**
 * Behind a VPN or corporate TLS inspection the HTTPS probe fails and the emulator stays "not validated": apps then say the phone is offline.
 * The probe goes over HTTP instead and the network is renewed. Every emulator a session uses gets it (a physical phone is never touched);
 * the answer says whether the emulator ended up online, so the session can say so instead of opening an app that sees no internet.
 */
async function validateEmulatorNetwork(adb, serial) {
  const shell = (...args) => run(adb, ['-s', serial, 'shell', ...args], 15000);
  const online = async () => networkValidated(await shell('dumpsys', 'connectivity'));
  try {
    if (await online()) return true;
    for (const key of ['captive_portal_https_url', 'captive_portal_http_url']) await shell('settings', 'put', 'global', key, 'http://connectivitycheck.gstatic.com/generate_204');
    await shell('svc', 'data', 'disable'); await delay(2000); await shell('svc', 'data', 'enable');
    for (let tries = 0; tries < 10; tries++) { if (await online()) return true; await delay(2000); }
    return false;
  } catch { return undefined; }
}

export const withNetwork = async (adb, target) => (await validateEmulatorNetwork(adb, target.id)) === false ? { ...target, offline: true } : target;
