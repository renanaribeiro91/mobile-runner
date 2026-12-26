// @ts-check
import { adbPhones, onDevice } from '../../../../src/contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { access as fileAccess } from 'node:fs/promises';
import { androidTool } from '../../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { ANDROID_IDENTITY_COMMAND, IDENTITY_TIMEOUT_MS, MIRRORING_APP, SCREEN_RECORDING_SETTINGS } from './agent-access.constants.mjs';
import { accessUrls, androidGroups, androidIdentity } from '../checks/android.mjs';
import { macItems, mirroringGap, systemName } from '../checks/computer.mjs';
import { createIphoneReader, iphoneGroups } from '../checks/iphone.mjs';
import { run } from '../checks/run-text.mjs';

export { accessUrls, androidGroups, androidIdentity, createIphoneReader, iphoneGroups, macItems, mirroringGap };
export { windowsName } from '../checks/computer.mjs';
export { readIphones } from '../checks/iphone.mjs';

/** @typedef {import('./access.types.d.mts').AccessItem} AccessItem */
/** @typedef {import('./access.types.d.mts').AccessGroup} AccessGroup */

/**
 * What the person allows once so the agent can drive browser, Android and iPhone without asking again,
 * grouped by where it is allowed: this computer (named by its system) and each connected phone by its own name.
 * Phone items are per connected phone and come from what the phone or the tools report; what cannot be read is a step to check on the phone.
 * With a `watch` subscribed (the Agents tab is open) the phones come from its shared snapshot, so a status read spawns nothing for them.
 * @param {{ platform?: NodeJS.Platform, exec?: typeof run, adb?: () => Promise<string | null>, watch?: ReturnType<typeof import('../../../../src/contexts/devices/infrastructure/inventory/watch/device-watch.mjs').createDeviceWatch>,
 *   evidence?: () => Promise<Record<string, { automation: 'ok' | 'missing', at: number }>>, signingTeam?: () => Promise<boolean | undefined>, screenRecording?: () => boolean | undefined, mirroringApp?: () => Promise<boolean>, openSettings?: (url: string) => unknown, computerTtlMs?: number, now?: () => number }} [deps]
 */
export function createAgentAccess({ platform = process.platform, exec = run, adb = () => androidTool('adb').catch(() => null), watch, evidence = async () => ({}), signingTeam = async () => undefined, screenRecording = () => undefined, mirroringApp = () => fileAccess(MIRRORING_APP).then(() => true, () => false), openSettings = () => {}, computerTtlMs = 60_000, now = Date.now } = {}) {
  // The slow reads (tool status, system name) are kept for a minute; Screen Recording is a quick local read and is asked every time, so allowing it shows at once.
  /** @type {{ at: number, tools: string | null, xcode: boolean, name: string, gap: string | null } | undefined} */
  let cached;
  async function computer(/** @type {boolean} */ physicalIphone) {
    if (!cached || now() - cached.at >= computerTtlMs) {
      const name = await systemName(platform, exec);
      cached = { at: now(), tools: await exec('/usr/sbin/DevToolsSecurity', ['-status']), xcode: /\.app\//.test(await exec('/usr/bin/xcode-select', ['-p']) ?? ''), name, gap: mirroringGap(name, await mirroringApp()) };
    }
    return /** @type {AccessGroup} */ ({ id: 'computer', name: `Neste Mac · ${cached.name}`, items: macItems({ tools: cached.tools, xcode: cached.xcode, signingTeam: physicalIphone ? await teamNow() : undefined, screenRecording: screenRecording(), mirroringGap: cached.gap, physicalIphone }) });
  }

  const fallbackIphones = createIphoneReader(exec);
  /** @type {{ at: number, value: boolean | undefined } | undefined} */
  let team;
  async function teamNow() {
    if (!team || now() - team.at >= computerTtlMs) team = { at: now(), value: await signingTeam().catch(() => undefined) };
    return team.value;
  }

  async function androidNow() {
    const snap = watch?.watching() ? watch.snapshot().android : null;
    if (snap) return snap;
    const adbPath = await adb();
    const phones = adbPath ? await adbPhones(adbPath, (file, args, timeout) => exec(file, args, timeout)).catch(() => null) : null;
    const list = phones?.filter(phone => !phone.id.startsWith('emulator-')).map(({ id, state }) => ({ serial: id, state })) ?? null;
    return list && Promise.all(list.map(async item => ({ ...item, ...(item.state === 'device' && adbPath ? androidIdentity(await exec(adbPath, [...onDevice(item.serial), 'shell', ANDROID_IDENTITY_COMMAND], IDENTITY_TIMEOUT_MS)) : null) })));
  }

  const status = async () => {
    /** @type {AccessGroup[]} */
    const groups = [];
    if (platform === 'darwin') {
      // The watch's first read may still be on its way: wait for that one instead of starting a second devicectl.
      let known = watch?.watching() ? watch.snapshot().ios : null;
      if (watch?.watching() && !known) { await watch.refresh(); known = watch.snapshot().ios; }
      const phones = known ?? await fallbackIphones();
      groups.push(await computer(Boolean(phones?.some((/** @type {any} */ phone) => phone.connected))), ...iphoneGroups(phones, await evidence()));
    }
    groups.push(...androidGroups(await androidNow()));
    return { groups };
  };

  return {
    status,
    /** Calls `listener` with a fresh status whenever a phone is plugged in or out, changes state or is allowed; the watching stops with the returned function. */
    subscribe(/** @type {(groups: Awaited<ReturnType<typeof status>>) => void} */ listener) {
      if (!watch) return () => {};
      return watch.subscribe(() => { void status().then(listener, () => {}); });
    },
    /** Re-reads what the watch cannot be told about (a phone only on the Wi-Fi, or evidence just written). */
    refresh: () => watch?.refresh() ?? Promise.resolve(),
    /** @param {string} id */
    async grant(id) {
      if (platform === 'darwin' && id === 'developer-tools') {
        // macOS shows its own password dialog; the Runner never sees the password.
        if (await exec('/usr/bin/osascript', ['-e', 'do shell script "/usr/sbin/DevToolsSecurity -enable" with administrator privileges']) === null) return { granted: false };
        cached = undefined;
        return { granted: true };
      }
      if (platform === 'darwin' && id === 'screen-recording') { await openSettings(SCREEN_RECORDING_SETTINGS); return { granted: false }; }
      throw Object.assign(new Error('ARGUMENT_INVALID'), { code: 'ARGUMENT_INVALID' });
    },
  };
}
