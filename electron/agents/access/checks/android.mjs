// @ts-check
import { XIAOMI, XIAOMI_STEP } from '../report/agent-access.constants.mjs';

/** @typedef {import('../report/access.types.d.mts').AccessItem} AccessItem */
/** @typedef {import('../report/access.types.d.mts').AccessGroup} AccessGroup */

/** Links the access items offer; the window opens only addresses it knows. */
export const accessUrls = Object.freeze({ usbRules: 'https://developer.android.com/studio/run/device' });

/** The phone's maker and model from what `ANDROID_IDENTITY_COMMAND` printed; the phone is then named by its model. @param {string | null} output */
export function androidIdentity(output) {
  if (output === null) return null;
  const named = (/** @type {string} */ key) => /** @type {RegExpExecArray | null} */ (new RegExp(`^${key}=(.*)$`, 'm').exec(output))?.[1].trim() || null;
  const identity = { manufacturer: named('m'), model: named('n') };
  return identity.manufacturer || identity.model ? identity : null;
}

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
