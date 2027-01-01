// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { MAX_MIRRORED } from '../../domain/mirroring/mirrored-phones.constants.mjs';
import { phonesInReach, phonesMeant } from '../../domain/mirroring/mirrored-phones.mjs';
import { look } from './mirror-keep.mjs';

/** @typedef {import('./phone-mirror.d.mts').Mirror} Mirror */
/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */
/** @typedef {import('./phone-mirror.d.mts').Stream} Stream */
/** @typedef {import('./phone-mirror.d.mts').Ending} Ending */
/** @typedef {import('../../domain/mirroring/mirrored-phones.mjs').Phone} Phone */

const naming = (/** @type {Phone[]} */ phones) => phones.map(phone => `${phone.name}${phone.missing ? ` (${phone.missing})` : ''}`).join('; ');

/** @param {ReturnType<typeof phonesInReach>} found */
const lacking = ({ phones, saved }) => [phones.length ? `Celulares encontrados: ${naming(phones)}.` : 'Nenhum celular encontrado: ligue pelo cabo ou use um já autorizado na mesma rede Wi-Fi.',
  ...(saved.length ? [`Já usados, fora de alcance agora: ${saved.map(phone => phone.name).join('; ')}.`] : [])].join(' ');

/** What the agent asks for: `show`, `hide`, `capture`, `record_start` or `record_stop`. @param {Mirror} mirror @param {(request: { action: string, device?: string }) => Promise<any>} askWindow @param {{ action: string, device?: string }} request */
export async function mirrorRequest(mirror, askWindow, { action, device }) {
  if (action !== 'show' && action !== 'hide') return askWindow({ action });
  const phones = await look(mirror);
  // One that dropped is on the screen and no longer in the list: it can still be taken off.
  const known = action === 'hide' ? [...new Map([...phones, ...[...mirror.shown.values()].map(entry => entry.phone)].map(phone => [phone.id, phone])).values()] : phones;
  const meant = phonesMeant(known, device);
  const usable = action === 'hide' ? meant : meant.filter(phone => phone.ready);
  if (!usable.length && action === 'hide') throw new RunnerError('MIRROR_EMPTY');
  if (!usable.length) throw new RunnerError('MIRROR_PHONE_NOT_READY', { reason: lacking(phonesInReach(phones, await mirror.saved.list())) });
  if (action === 'show' && usable.length > MAX_MIRRORED) throw new RunnerError('MIRROR_CHOICE_NEEDED', { reason: `Diga qual espelhar (até ${MAX_MIRRORED}): ${naming(usable)}.` });
  let answer;
  for (const phone of usable) answer = await askWindow({ action, device: phone.id });
  return answer;
}
