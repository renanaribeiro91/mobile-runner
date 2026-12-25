import { adbPhones, onDevice } from '../../src/contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { execFile } from '../../src/shared/process/execution/child.mjs';
import { access as fileAccess, readFile } from 'node:fs/promises';
import os from 'node:os';
import { iphoneReachable } from '../../src/contexts/devices/infrastructure/ios/device/devicectl.mjs';
import { androidTool } from '../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { devicePaths } from '../../src/shared/domain/devices/device-paths.mjs';

/** Links the access items offer; the window opens only addresses it knows. */
export const accessUrls = Object.freeze({ usbRules: 'https://developer.android.com/studio/run/device' });

/** @typedef {{ id: string, title: string, purpose: string, detail?: string, state: 'ok' | 'missing' | 'unknown', where: string, action?: string, steps?: string[], url?: string }} AccessItem */
/** @typedef {{ id: string, name: string, items: AccessItem[] }} AccessGroup */

const run = (/** @type {string} */ file, /** @type {string[]} */ args, /** @type {number} */ timeout = 60_000) => new Promise(resolve => {
  execFile(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error ? null : String(stdout).trim()));
});

/** Windows 11 still reports itself as Windows 10 in its product name; the build number tells them apart. */
export const windowsName = (/** @type {string} */ release) => Number(release.split('.')[2]) >= 22000 ? 'Windows 11' : 'Windows 10';

/** The computer's system as people know it: "macOS 26.1", "Windows 11", "Ubuntu 24.04 LTS". */
async function systemName(/** @type {NodeJS.Platform} */ platform, exec = run) {
  if (platform === 'darwin') { const version = await exec('/usr/bin/sw_vers', ['-productVersion']); return version ? `macOS ${version}` : 'macOS'; }
  if (platform === 'win32') return windowsName(os.release());
  const release = await readFile('/etc/os-release', 'utf8').catch(() => '');
  return /^PRETTY_NAME="?([^"\n]+)"?/m.exec(release)?.[1] ?? 'Linux';
}

// Labels as the phones show them in Portuguese (iOS 26 Settings strings; Android's stock Settings).
const XIAOMI = /xiaomi|redmi|poco/i;
const XIAOMI_STEP = 'Em Xiaomi, Redmi e POCO, ligue também Depuração USB (Configurações de segurança).';
const hhmm = (/** @type {number} */ at) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** One device shell line per property, each named, so the answer does not depend on which line came first: the maker as `m=` and the model as `n=`. */
export const ANDROID_IDENTITY_COMMAND = 'echo m=$(getprop ro.product.manufacturer); echo n=$(getprop ro.product.model)';
const IDENTITY_TIMEOUT_MS = 10_000;

/** The phone's maker and model from what `ANDROID_IDENTITY_COMMAND` printed; the phone is then named by its model. @param {string | null} output */
export function androidIdentity(output) {
  if (output === null) return null;
  const named = (/** @type {string} */ key) => /** @type {RegExpExecArray | null} */ (new RegExp(`^${key}=(.*)$`, 'm').exec(output))?.[1].trim() || null;
  const identity = { manufacturer: named('m'), model: named('n') };
  return identity.manufacturer || identity.model ? identity : null;
}

const IPHONE_DEVELOPER_MODE = [`Em ${devicePaths.iphoneDeveloperMode}, ligue e reinicie o iPhone; depois de reiniciar, toque em Ativar.`, 'Se a opção não aparecer, conecte o iPhone por cabo a este Mac uma vez e abra Ajustes de novo.'];
const MIRRORING_APP = '/System/Applications/iPhone Mirroring.app';
const SCREEN_RECORDING_SETTINGS = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';
const IPHONE_UI_AUTOMATION = [`Em ${devicePaths.iphoneUiAutomation}, deixe ligado.`, 'O menu Desenvolvedor só aparece com o Modo Desenvolvedor ligado.'];

/**
 * One group per connected Android phone, named by its model, with what it needs allowed, always the USB debugging item: `device` is reachable and allowed (state ok), `unauthorized` waits for Permitir on the phone,
 * `no permissions` is a Linux USB rule. A phone that is still connecting or does not answer is not connected, so it has no group.
 * @param {{ serial: string, state: string, manufacturer?: string | null, model?: string | null }[] | null} devices @returns {AccessGroup[]}
 */
export function androidGroups(devices) {
  return (devices ?? []).flatMap(phone => {
    const xiaomi = phone.manufacturer && XIAOMI.test(phone.manufacturer) ? [XIAOMI_STEP] : [];
    const base = { id: 'android-debugging', title: 'Depuração USB', purpose: 'Deixa o agente instalar o app neste aparelho, tocar e digitar nele.', where: 'No celular', state: /** @type {const} */ ('missing') };
    /** @type {AccessItem[]} */
    let items;
    if (phone.state === 'device') items = [{ ...base, state: 'ok' }];
    else if (phone.state === 'unauthorized') items = [{ ...base, detail: 'O aparelho está esperando você autorizar este computador.', steps: ['Desbloqueie o aparelho e, na pergunta sobre este computador, marque Sempre permitir e toque em Permitir.', ...xiaomi] }];
    else if (phone.state === 'no permissions') items = [{ ...base, detail: 'O Linux não liberou o acesso USB a este aparelho.', url: accessUrls.usbRules, steps: ['Adicione seu usuário ao grupo plugdev e instale a regra udev do fabricante do aparelho.', 'Reconecte o cabo e confira de novo.'] }];
    else return [];
    return [{ id: `android:${phone.serial}`, name: `${phone.model || phone.serial} · Android`, items }];
  });
}

/** Physical iPhones from `devicectl list devices` JSON: what the phone itself reports about each one. @param {string | null} json */
export function readIphones(json) {
  try {
    return JSON.parse(json ?? '').result.devices.filter((/** @type {any} */ device) => device.hardwareProperties?.reality === 'physical' && device.hardwareProperties?.platform === 'iOS')
      .map((/** @type {any} */ device) => ({ id: device.identifier, udid: device.hardwareProperties.udid, name: device.deviceProperties?.name ?? 'iPhone', os: device.deviceProperties?.osVersionNumber ?? '',
        developerMode: device.deviceProperties?.developerModeStatus ?? 'unknown', paired: device.connectionProperties?.pairingState !== 'unpaired', connection: device.connectionProperties?.transportType ?? '', connected: iphoneReachable(device) }));
  } catch { return null; }
}

const DEVICECTL = '/usr/bin/xcrun';
const listArgs = ['devicectl', 'list', 'devices', '--quiet', '--json-output', '/dev/stdout'];
const detailsArgs = (/** @type {string} */ id) => ['devicectl', 'device', 'info', 'details', '--device', id, '--quiet', '--json-output', '/dev/stdout'];
const DETAILS_TIMEOUT_MS = 10_000;
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 5 * 60_000;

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

/** What this Mac lacks for iPhone Mirroring, only when it can be told: the macOS version and the app. The Apple Account cannot be read, so it is never claimed. @param {string} system "macOS 26.1" @param {boolean} appPresent */
export function mirroringGap(system, appPresent) {
  const major = Number(/macOS (\d+)/.exec(system)?.[1]);
  if (major < 15) return `O Espelhamento do iPhone precisa do macOS 15 ou mais novo; este Mac está no macOS ${major}.`;
  return appPresent ? null : 'O app iPhone Mirroring não está neste Mac.';
}

/**
 * What this Mac allows the agent, each item with what was read (allowed or missing). Developer Tools matter only with Xcode installed (it is what asks for the password). Screen Recording shows only when a physical
 * iPhone is connected and the Mac has no usable signing team: then the iPhone Mirroring is the control, and it needs the permission. The signing team itself is the Runner's business, never listed.
 * @param {{ tools: string | null, xcode: boolean, signingTeam: boolean | undefined, screenRecording: boolean | undefined, mirroringGap?: string | null, physicalIphone?: boolean }} read @returns {AccessItem[]}
 */
export function macItems({ tools, xcode, signingTeam, screenRecording, mirroringGap: gap = null, physicalIphone = true }) {
  /** @type {AccessItem[]} */
  const items = [];
  if (xcode && tools !== null) {
    const ready = /\benabled\b/i.test(tools);
    items.push({ id: 'developer-tools', title: 'Ferramentas de desenvolvedor', purpose: 'Sem isso, o Mac pede sua senha toda vez que o Runner abre o controle do iPhone ou do Simulador.', where: 'No Mac', state: ready ? 'ok' : 'missing', ...(ready ? {} : { action: 'Liberar' }) });
  }
  if (physicalIphone && signingTeam === false && screenRecording !== undefined) items.push({ id: 'screen-recording', title: 'Gravação de Tela', purpose: 'Sem equipe de assinatura, o Runner vê e toca no iPhone pelo Espelhamento do iPhone, que precisa desta permissão.', where: 'No Mac', state: screenRecording ? 'ok' : 'missing',
    ...screenRecording ? {} : { action: 'Abrir ajuste', steps: [`Abra ${devicePaths.macScreenRecording}. Se o Mobile Runner já aparece ligado de uma versão anterior, remova-o da lista (botão −) e adicione de novo uma vez (as próximas atualizações mantêm o ajuste); depois abra o Runner de novo.`, ...gap ? [gap] : []] } });
  return items;
}

/**
 * What the person allows once so the agent can drive browser, Android and iPhone without asking again,
 * grouped by where it is allowed: this computer (named by its system) and each connected phone by its own name.
 * Phone items are per connected phone and come from what the phone or the tools report; what cannot be read is a step to check on the phone.
 * With a `watch` subscribed (the Agents tab is open) the phones come from its shared snapshot, so a status read spawns nothing for them.
 * @param {{ platform?: NodeJS.Platform, exec?: typeof run, adb?: () => Promise<string | null>, watch?: ReturnType<typeof import('../../src/contexts/devices/infrastructure/inventory/device-watch.mjs').createDeviceWatch>,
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
    subscribe(/** @type {(status: Awaited<ReturnType<typeof status>>) => void} */ listener) {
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
