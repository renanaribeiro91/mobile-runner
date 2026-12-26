// @ts-check
import { iphoneReachable } from '../../../../src/contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { devicePaths } from '../../../../src/shared/domain/devices/device-paths.mjs';
import { IPHONE_DEVELOPER_MODE, IPHONE_UI_AUTOMATION, DEVICECTL, DETAILS_TIMEOUT_MS, RETRY_BASE_MS, RETRY_MAX_MS } from '../report/agent-access.constants.mjs';
import { run } from './run-text.mjs';

/** @typedef {import('../report/access.types.d.mts').AccessItem} AccessItem */
/** @typedef {import('../report/access.types.d.mts').AccessGroup} AccessGroup */

const hhmm = (/** @type {number} */ at) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Physical iPhones from `devicectl list devices` JSON: what the phone itself reports about each one. @param {string | null} json */
export function readIphones(json) {
  try {
    return JSON.parse(json ?? '').result.devices.filter((/** @type {any} */ device) => device.hardwareProperties?.reality === 'physical' && device.hardwareProperties?.platform === 'iOS')
      .map((/** @type {any} */ device) => ({ id: device.identifier, udid: device.hardwareProperties.udid, name: device.deviceProperties?.name ?? 'iPhone', os: device.deviceProperties?.osVersionNumber ?? '',
        developerMode: device.deviceProperties?.developerModeStatus ?? 'unknown', paired: device.connectionProperties?.pairingState !== 'unpaired', connection: device.connectionProperties?.transportType ?? '', connected: iphoneReachable(device) }));
  } catch { return null; }
}

const listArgs = ['devicectl', 'list', 'devices', '--quiet', '--json-output', '/dev/stdout'];
const detailsArgs = (/** @type {string} */ id) => ['devicectl', 'device', 'info', 'details', '--device', id, '--quiet', '--json-output', '/dev/stdout'];

/**
 * Reads the paired iPhones, and at once: the list never waits for Developer Mode. A reachable phone whose mode the listing does not state (CoreDevice opens the connection only on demand)
 * is asked in the background with `device info details`, one read per phone at a time and a short timeout; a definite answer is kept until the phone's connection changes or it goes away,
 * and `onChange` tells the watch to read again so the mode arrives. A read that fails or says nothing is not kept: it is tried again on a later read, after a growing wait.
 * @param {typeof run} exec @param {{ onChange?: () => void, now?: () => number, retryMs?: number }} [options]
 */
export function createIphoneReader(exec = run, { onChange = () => {}, now = Date.now, retryMs = RETRY_BASE_MS } = {}) {
  /** @type {Map<string, { connection: string, mode: string }>} */
  const known = new Map();
  /** @type {Map<string, { connection: string, at: number, attempts: number }>} */
  const failed = new Map();
  /** @type {Set<string>} */
  const reading = new Set();
  const waitFor = (/** @type {number} */ attempts) => Math.min(retryMs * 2 ** (attempts - 1), Math.max(RETRY_MAX_MS, retryMs));
  async function readMode(/** @type {any} */ phone) {
    reading.add(phone.id);
    let mode;
    try { mode = JSON.parse(await exec(DEVICECTL, detailsArgs(phone.id), DETAILS_TIMEOUT_MS) ?? '').result.deviceProperties?.developerModeStatus; } catch { mode = undefined; }
    reading.delete(phone.id);
    if (mode === 'enabled' || mode === 'disabled') { known.set(phone.id, { connection: phone.connection, mode }); failed.delete(phone.id); onChange(); return; }
    failed.set(phone.id, { connection: phone.connection, at: now(), attempts: (failed.get(phone.id)?.attempts ?? 0) + 1 });
  }
  return async () => {
    const phones = readIphones(await exec(DEVICECTL, listArgs));
    if (!phones) return phones;
    const reachable = new Set(phones.filter((/** @type {any} */ phone) => phone.connected).map((/** @type {any} */ phone) => phone.id));
    for (const id of [...known.keys(), ...failed.keys()]) if (!reachable.has(id)) { known.delete(id); failed.delete(id); }
    return phones.map((/** @type {any} */ phone) => {
      if (!phone.connected || phone.developerMode !== 'unknown') return phone;
      const remembered = known.get(phone.id);
      if (remembered?.connection === phone.connection) return { ...phone, developerMode: remembered.mode };
      const miss = failed.get(phone.id);
      if (!reading.has(phone.id) && (!miss || miss.connection !== phone.connection || now() - miss.at >= waitFor(miss.attempts))) void readMode(phone);
      return phone;
    });
  };
}

/**
 * One group per connected iPhone, named by the phone, with all it needs: the trust of this computer, Developer Mode, and UI Automation (the phone reports it only when it asked for the passcode as the control opened).
 * What the phone has not told is `unknown`, never claimed; a phone with no open connection has no group.
 * @param {{ id: string, udid: string, name: string, developerMode: string, connected: boolean, paired?: boolean }[] | null} phones
 * @param {Record<string, { automation: 'ok' | 'missing', at: number }>} evidence by udid @returns {AccessGroup[]}
 */
export function iphoneGroups(phones, evidence = {}) {
  const modePurpose = 'Deixa o agente instalar o app neste iPhone e abri-lo.';
  const automationPurpose = 'Evita que o iPhone peça o código dele quando o agente toca no app ou quando a tela aparece sem cabo.';
  return (phones ?? []).filter(phone => phone.connected).map(phone => {
    const seen = evidence[phone.udid];
    const trusted = phone.paired !== false;
    const mode = !trusted ? 'unknown' : phone.developerMode === 'enabled' ? 'ok' : phone.developerMode === 'disabled' ? 'missing' : 'unknown';
    const automation = trusted ? seen?.automation ?? 'unknown' : 'unknown';
    /** @type {AccessItem[]} */
    const items = [
      !trusted
        ? { id: 'iphone-trust', title: 'Confiar neste computador', purpose: modePurpose, where: 'No iPhone', state: 'missing', detail: 'O iPhone ainda não confia neste computador.', steps: [`${devicePaths.iphoneTrustComputer}.`] }
        : { id: 'iphone-trust', title: 'Confiar neste computador', purpose: modePurpose, where: 'No iPhone', state: 'ok' },
      { id: 'iphone-developer-mode', title: 'Modo Desenvolvedor', purpose: modePurpose, where: 'No iPhone', state: mode, ...(mode === 'missing' ? { steps: IPHONE_DEVELOPER_MODE } : {}) },
      { id: 'iphone-ui-automation', title: 'Automação de Interface', purpose: automationPurpose, where: 'No iPhone', state: automation,
        ...(automation === 'missing' && seen ? { detail: `O iPhone pediu isso ao abrir o controle, às ${hhmm(seen.at)}.`, steps: IPHONE_UI_AUTOMATION } : {}),
        ...(automation === 'unknown' ? { detail: 'O iPhone só informa isso quando o controle do aparelho abre.' } : {}) },
    ];
    return { id: `iphone:${phone.udid}`, name: `${phone.name} · iPhone`, items };
  });
}
