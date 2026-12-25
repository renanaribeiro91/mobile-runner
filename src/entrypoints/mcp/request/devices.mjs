// @ts-check
import { optionList, words } from '../../../shared/domain/values/resolution.mjs';
import { Stop, orQuestion, pick } from './ask.mjs';

/** @typedef {import('../tools/tool.d.mts').Call} Call */

const PHYSICAL_TERMS = new Set(['fisico', 'physical']);
const VIRTUAL_TERMS = new Set(['emulador', 'emulator', 'simulador', 'simulator']);

/** Whether a listed device is a real one in the person's hand. @param {any} device */
export const isPhysical = device => typeof device.physical === 'boolean' ? device.physical : device.state === 'ATTACHED' && !/^emulator-/.test(device.id) && !/^[A-F0-9-]{36}$/i.test(device.id);

/** @param {string} platform */
const physicalHelp = platform => platform === 'ios'
  ? 'Nenhum iPhone físico conectado. A pessoa precisa ligar o aparelho por cabo ou Wi-Fi, desbloquear e tocar em Confiar neste computador.'
  : 'Nenhum aparelho Android físico conectado. A pessoa precisa conectar o cabo, desbloquear e autorizar a depuração USB.';

/** @param {string} term @param {string} platform @param {Call} call @returns {Promise<{ id: string, name?: string, why?: string }>} */
export async function chooseDevice(term, platform, call, boot = false) {
  /** @type {any[]} */
  const devices = await call('devices.list', { platform });
  const termWords = words(term);
  const exact = devices.find(device => device.id === term);
  if (exact) return { id: exact.id, name: exact.name };
  const one = (/** @type {string} */ kind, /** @type {any[]} */ found, /** @type {string} */ why) => {
    if (found.length > 1) throw new Stop(`Mais de um ${kind}: ${optionList(found)}. Qual deles?`, { field: 'device', options: found });
    return { id: found[0].id, name: found[0].name, why: `${found[0].name ?? found[0].id} — ${why}` };
  };
  if (termWords.some(word => PHYSICAL_TERMS.has(word))) {
    const found = devices.filter(device => device.state === 'ATTACHED' && isPhysical(device));
    if (!found.length) throw new Stop(physicalHelp(platform));
    return one('aparelho físico conectado', found, 'único físico conectado');
  }
  if (termWords.some(word => VIRTUAL_TERMS.has(word))) {
    const running = devices.filter(device => device.state === 'ATTACHED' && !isPhysical(device));
    if (running.length) return one('aparelho virtual ligado', running, 'único virtual ligado');
    const bootable = devices.filter(device => device.state === 'BOOTABLE');
    if (!bootable.length) throw new Stop(platform === 'android' ? 'Não há emulador Android. Use prerequisite_install com id android-emulator.' : 'Não há simulador do iPhone. Use prerequisite_install com id ios-simulator-runtime.');
    const chosen = one('aparelho virtual que dá para ligar', bootable, boot ? 'único virtual disponível, ligado agora' : 'único virtual disponível');
    if (!boot) return chosen;
    const booted = await call('devices.boot', { platform, device: chosen.id });
    return { id: booted?.id ?? chosen.id, name: chosen.name, why: chosen.why };
  }
  const named = pick('Aparelho', term, devices.filter(device => device.state !== 'IMAGE_MISSING'), 'device');
  return { id: named.id, name: named.name };
}

/** The device a phrase names ("físico", "emulador", part of a name, an id) on a native platform: the id, or the question. @param {string} term @param {string} platform @param {Call} call */
export const resolveDevice = (term, platform, call) => orQuestion(async () => (await chooseDevice(term, platform, call)).id);

/** The device whose whole name (or id, or its name without the version in parentheses) the phrase says, the longest when one name holds another ("Pixel 7" in "Pixel 7 Pro"); none when no device is named or two are. @param {string} phrase @param {string} platform @param {Call} call */
export async function deviceNamedIn(phrase, platform, call) {
  const said = new Set(words(phrase));
  const devices = /** @type {any[]} */ (await call('devices.list', { platform }).catch(() => []));
  const hits = devices.map(device => ({ id: device.id, size: Math.max(0, ...[device.name, String(device.name ?? '').replace(/\(.*?\)/g, ' '), String(device.id).replace(/^avd:/, '')].filter(Boolean).map(name => words(name)).filter(parts => parts.length && parts.every(part => said.has(part))).map(parts => parts.length)) })).filter(hit => hit.size > 0);
  const longest = Math.max(0, ...hits.map(hit => hit.size));
  const best = hits.filter(hit => hit.size === longest);
  return best.length === 1 ? best[0].id : undefined;
}
