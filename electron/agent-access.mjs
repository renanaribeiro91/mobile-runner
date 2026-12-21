import { execFile } from '../src/infrastructure/process/child.mjs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { androidTool, iphoneReachable } from '../src/infrastructure/native/devices.mjs';
import { parseAdbLine } from '../src/infrastructure/native/android.mjs';
import { devicePaths } from '../src/domain/device-paths.mjs';

/** Links the access items offer; the window opens only addresses it knows. */
export const accessUrls = Object.freeze({ usbDriver: 'https://developer.android.com/studio/run/oem-usb', usbRules: 'https://developer.android.com/studio/run/device' });

/** @typedef {{ id: string, title: string, detail: string, state?: 'ok' | 'missing', label?: string, action?: string, steps?: string[], url?: string }} AccessItem */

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

/** @param {string | null} list the output of `adb devices` */
export function androidDevices(list) {
  return (list ?? '').split('\n').slice(1).flatMap(line => parseAdbLine(line) ?? [])
    .filter(item => !item.serial.startsWith('emulator-'));
}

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

const WIRELESS_HINT = 'Conecte por cabo, ou deixe-o desbloqueado no mesmo Wi-Fi.';
const ANDROID_DEVELOPER_OPTIONS = `Se não houver Opções do desenvolvedor: em ${devicePaths.androidAbout} (na Samsung, › Informações do software), toque 7 vezes em Número da versão.`;
const ANDROID_USB_DEBUGGING = `Em ${devicePaths.androidDeveloperOptions}, ligue Depuração USB (sem cabo: Depuração por Wi-Fi, Android 11 ou mais novo).`;
const IPHONE_DEVELOPER_MODE = [`Em ${devicePaths.iphoneDeveloperMode}, ligue e reinicie o iPhone; depois de reiniciar, toque em Ativar.`, 'Se a opção não aparecer, conecte o iPhone por cabo a este Mac uma vez e abra Ajustes de novo.'];
const IPHONE_UI_AUTOMATION = [`Em ${devicePaths.iphoneUiAutomation}, deixe ligado.`, 'O menu Desenvolvedor só aparece com o Modo Desenvolvedor ligado.'];

/**
 * One item per Android phone, named by its model, from what adb reports for it: `device` is reachable and allowed, `unauthorized` waits for Permitir on the phone,
 * `offline` is not reachable. With no phone there is nothing to read, so the item says what to connect.
 * @param {{ serial: string, state: string, manufacturer?: string | null, model?: string | null }[] | null} devices
 */
export function androidItems(devices) {
  if (!devices?.length) return [{ id: 'android-debugging', title: 'Depuração USB', label: 'Sem aparelho', detail: 'Sem um Android conectado, o agente não instala nem toca em app nenhum. Conecte um por cabo, ou ligue a depuração sem fio, para o Runner conferir.',
    steps: [ANDROID_DEVELOPER_OPTIONS, ANDROID_USB_DEBUGGING, 'Ao conectar, toque em Permitir quando o aparelho perguntar por este computador.'] }];
  return devices.map(phone => {
    const name = phone.model || phone.serial;
    const xiaomi = phone.manufacturer && XIAOMI.test(phone.manufacturer) ? [XIAOMI_STEP] : [];
    const base = { id: `android-debugging:${phone.serial}`, title: `${name}: Depuração USB` };
    if (phone.state === 'device') return { ...base, state: 'ok', detail: `Ligada e autorizada em ${name}: o agente instala o app, toca e digita neste aparelho.` };
    if (phone.state === 'unauthorized') return { ...base, state: 'missing', detail: `${name} está esperando você autorizar este computador. Até lá, o agente não instala nem toca no app.`, steps: ['Desbloqueie o aparelho e toque em Permitir na pergunta sobre este computador.', ...xiaomi] };
    if (phone.state === 'no permissions') return { ...base, state: 'missing', detail: `O Linux não liberou o acesso USB a ${name}. Até lá, o agente não instala nem toca no app.`, steps: ['Adicione seu usuário ao grupo plugdev e instale a regra udev do fabricante do aparelho.', 'Reconecte o cabo e confira de novo.'] };
    if (['authorizing', 'connecting'].includes(phone.state)) return { ...base, label: 'Conectando', detail: `${name} está conectando. Aguarde alguns segundos; se pedir, confirme a autorização no aparelho.` };
    return { ...base, label: 'Sem conexão', detail: `${name} aparece, mas não responde (offline). O agente só volta a usá-lo quando ele responder.`, steps: ['Troque o cabo ou a porta USB e reconecte.', `Em ${devicePaths.androidDeveloperOptions}, desligue e ligue Depuração USB.`, ...xiaomi] };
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
 * Per iPhone: Developer Mode as the phone reports it, and UI Automation from what happened when the control agent opened on it
 * (the phone does not report it): opened without asking for the passcode means allowed; no evidence yet means check on the phone.
 * A phone with no open connection reports nothing now, so its items ask to connect it instead of repeating what it last said.
 * @param {{ id: string, udid: string, name: string, developerMode: string, connected: boolean, paired?: boolean }[] | null} phones
 * @param {Record<string, { automation: 'ok' | 'missing', at: number }>} evidence by udid
 * @param {{ signingTeam?: boolean, screenRecording?: boolean }} [mac] what this Mac reports for driving a physical iPhone; absent when unknown
 */
export function iphoneItems(phones, evidence = {}, mac = {}) {
  if (!phones?.length) return [
    { id: 'iphone-developer-mode', title: 'Modo Desenvolvedor', label: 'Sem aparelho', detail: 'Sem um iPhone conectado, o agente não instala nem toca em app nenhum. Conecte um por cabo, ou deixe-o desbloqueado no mesmo Wi-Fi, para o Runner conferir.',
      steps: IPHONE_DEVELOPER_MODE },
    { id: 'iphone-ui-automation', title: 'Automação de Interface', label: 'Sem aparelho', detail: 'Sem isso, o iPhone pede o código dele sempre que o agente começa a tocar e digitar no app.',
      steps: IPHONE_UI_AUTOMATION }];
  const shared = [
    ...mac.signingTeam === undefined ? [] : [{ id: 'iphone-signing-team', title: 'Equipe de assinatura Apple', ...(mac.signingTeam
      ? { state: 'ok', detail: 'Este Mac tem uma equipe Apple para assinar o agente que controla o iPhone.' }
      : { state: 'missing', detail: 'Sem uma equipe Apple neste Mac, o agente não consegue abrir o controle do iPhone.', steps: [`Em ${devicePaths.xcodeAccounts}, entre com o Apple ID e crie o certificado de desenvolvimento em Gerenciar Certificados.`] }) }],
    ...mac.screenRecording === undefined ? [] : [{ id: 'iphone-screen-recording', title: 'Ver a tela do iPhone sem o controle', ...(mac.screenRecording
      ? { state: 'ok', detail: 'O Mobile Runner pode gravar a tela deste Mac: o iPhone aparece aqui pelo iPhone Mirroring mesmo com o controle pelo agente desligado.' }
      : { state: 'missing', detail: 'Sem isso, a tela do iPhone não aparece aqui enquanto o controle pelo agente está desligado.', steps: [`Em ${devicePaths.macScreenRecording}, ligue o Mobile Runner e abra o app de novo.`] }) }],
  ];
  return [...phones.flatMap(phone => {
    if (phone.paired === false) return [{ id: `iphone-trust:${phone.udid}`, title: `${phone.name}: Confiar neste computador`, state: 'missing', detail: `${phone.name} ainda não confia neste computador. Até lá, o agente não instala nem abre o app.`, steps: [`${devicePaths.iphoneTrustComputer}.`] }];
    if (!phone.connected) return [
      { id: `iphone-developer-mode:${phone.udid}`, title: `${phone.name}: Modo Desenvolvedor`, label: 'Sem conexão', detail: `${phone.name} não está conectado agora. O agente só volta a usá-lo quando ele responder. ${WIRELESS_HINT}` },
      { id: `iphone-ui-automation:${phone.udid}`, title: `${phone.name}: Automação de Interface`, label: 'Sem conexão', detail: `${phone.name} não está conectado agora. O Runner confere assim que ele responder. ${WIRELESS_HINT}` }];
    const seen = evidence[phone.udid];
    const mode = phone.developerMode === 'enabled'
      ? { state: 'ok', detail: `Ligado em ${phone.name}: o agente instala o app e o abre neste aparelho.` }
      : phone.developerMode === 'unknown'
        ? { label: 'Conferir no iPhone', detail: `${phone.name} ainda não informou o Modo Desenvolvedor. Sem ele ligado, o agente não instala nem abre o app.`, steps: IPHONE_DEVELOPER_MODE }
        : { state: 'missing', detail: `Desligado em ${phone.name}: sem ele, o agente não instala nem abre o app.`, steps: IPHONE_DEVELOPER_MODE };
    const automation = seen?.automation === 'ok'
      ? { state: 'ok', detail: `Ligada em ${phone.name}: o controle da tela abriu lá às ${hhmm(seen.at)}.` }
      : seen?.automation === 'missing'
        ? { state: 'missing', detail: `${phone.name} pediu a Automação de Interface ao abrir o controle, às ${hhmm(seen.at)}.`, steps: IPHONE_UI_AUTOMATION }
        : { label: 'Conferir no iPhone', detail: `O iPhone não informa isso. O Runner confirma aqui assim que o controle da tela abrir em ${phone.name}.`, steps: IPHONE_UI_AUTOMATION };
    return [{ id: `iphone-developer-mode:${phone.udid}`, title: `${phone.name}: Modo Desenvolvedor`, ...mode }, { id: `iphone-ui-automation:${phone.udid}`, title: `${phone.name}: Automação de Interface`, ...automation }];
  }), ...shared];
}

/**
 * What the person allows once so the agent can drive browser, Android and iPhone without asking again,
 * grouped by where it is allowed: this computer (named by its system) and each kind of phone.
 * Phone items are per connected phone and come from what the phone or the tools report; what cannot be read is a step to check on the phone.
 * With a `watch` subscribed (the Agents tab is open) the phones come from its shared snapshot, so a status read spawns nothing for them.
 * @param {{ platform?: NodeJS.Platform, exec?: typeof run, adb?: () => Promise<string | null>, watch?: ReturnType<typeof import('../src/infrastructure/native/device-watch.mjs').createDeviceWatch>,
 *   evidence?: () => Promise<Record<string, { automation: 'ok' | 'missing', at: number }>>, signingTeam?: () => Promise<boolean | undefined>, screenRecording?: () => boolean | undefined, computerTtlMs?: number, now?: () => number }} [deps]
 */
export function createAgentAccess({ platform = process.platform, exec = run, adb = () => androidTool('adb').catch(() => null), watch, evidence = async () => ({}), signingTeam = async () => undefined, screenRecording = () => undefined, computerTtlMs = 60_000, now = Date.now } = {}) {
  /** @type {{ at: number, group: { id: string, name: string, items: AccessItem[] } } | undefined} */
  let cached;
  async function computer() {
    if (cached && now() - cached.at < computerTtlMs) return cached.group;
    /** @type {AccessItem[]} */
    const items = [];
    if (platform === 'darwin') {
      const tools = await exec('/usr/sbin/DevToolsSecurity', ['-status']);
      items.push({ id: 'developer-tools', title: 'Ferramentas de desenvolvedor', detail: 'Sem isso, o Mac pede sua senha sempre que o agente abre o controle do iPhone ou do Simulador.',
        state: /\benabled\b/i.test(tools ?? '') ? 'ok' : 'missing', action: 'Liberar' });
    } else if (platform === 'win32') {
      items.push({ id: 'android-driver', title: 'Driver USB do Android', detail: 'O Windows só enxerga o aparelho com o driver do fabricante.',
        steps: ['Instale o driver USB do fabricante do aparelho e reconecte o cabo.'], url: accessUrls.usbDriver });
    } else {
      items.push({ id: 'android-usb', title: 'Acesso USB ao Android', detail: 'O sistema só deixa o agente falar com o aparelho com a permissão de USB.',
        steps: ['Adicione seu usuário ao grupo plugdev e instale as regras udev do Android.', 'Saia da sessão e entre de novo.'], url: accessUrls.usbRules });
    }
    const group = { id: 'computer', name: `Neste computador · ${await systemName(platform, exec)}`, items };
    cached = { at: now(), group };
    return group;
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
    const list = androidDevices(adbPath ? await exec(adbPath, ['devices']) : null);
    return Promise.all(list.map(async item => ({ ...item, ...(item.state === 'device' && adbPath ? androidIdentity(await exec(adbPath, ['-s', item.serial, 'shell', ANDROID_IDENTITY_COMMAND], IDENTITY_TIMEOUT_MS)) : null) })));
  }

  const status = async () => {
    const groups = [await computer()];
    if (platform === 'darwin') {
      // The watch's first read may still be on its way: wait for that one instead of starting a second devicectl.
      let known = watch?.watching() ? watch.snapshot().ios : null;
      if (watch?.watching() && !known) { await watch.refresh(); known = watch.snapshot().ios; }
      const phones = known ?? await fallbackIphones();
      groups.push({ id: 'iphone', name: 'No iPhone', items: iphoneItems(phones, await evidence(), phones?.some(phone => phone.connected) ? { signingTeam: await teamNow(), screenRecording: screenRecording() } : {}) });
    }
    groups.push({ id: 'android', name: 'No Android', items: androidItems(await androidNow()) });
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
      throw Object.assign(new Error('ARGUMENT_INVALID'), { code: 'ARGUMENT_INVALID' });
    },
  };
}
