// @ts-check
import { lostFrame, retryIn } from '../../domain/screen/picture/picture-retries.mjs';
import { TRIES } from '../../domain/screen/picture/picture-retries.constants.mjs';
import { appleTaken, showPicture, viewOf } from './mirror-view.mjs';

/** @typedef {import('./phone-mirror.d.mts').Mirror} Mirror */
/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */
/** @typedef {import('./phone-mirror.d.mts').Stream} Stream */
/** @typedef {import('./phone-mirror.d.mts').Ending} Ending */

/** Looks for the phones, remembering the ones that are ready. @param {Mirror} mirror */
export async function look(mirror) {
  mirror.seen = await mirror.list();
  for (const phone of mirror.seen) if (phone.ready) mirror.known.set(phone.id, phone);
  return mirror.seen;
}

const pause = (/** @type {Mirror} */ mirror, /** @type {Shown} */ entry, /** @type {number} */ ms) => Promise.race([mirror.wait(ms), new Promise(resolve => { entry.wake = () => resolve(undefined); })]);

/** Waits for a phone that dropped to be there again, saying what it lacks meanwhile. @param {Mirror} mirror @param {Shown} entry */
async function comeBack(mirror, entry) {
  let reconnected = false;
  for (let looks = 0; !entry.stopped; looks++) {
    const found = (await look(mirror).catch(() => /** @type {Mirror['seen']} */ ([]))).find(phone => phone.id === entry.phone.id);
    // Taken off while it was looked for: its place may already belong to a new picture.
    if (entry.stopped) return;
    if (found?.ready) { entry.phone = found; return; }
    mirror.post(entry.phone.id, { kind: 'lost', ...(found?.missing ? { text: found.missing } : {}) });
    // A Wi-Fi way that was opened again is looked at at once, one time: one that says it is back and never shows up must not spin.
    if (!found && entry.phone.platform === 'android' && await mirror.reach(entry.phone.id).catch(() => false) && !reconnected) { reconnected = true; continue; }
    await pause(mirror, entry, retryIn(looks));
  }
}

/** Shows the phone, and again each time its picture ends, until it is taken off. @param {Mirror} mirror @param {Shown} entry @param {boolean} away */
export async function keepShown(mirror, entry, away) {
  let failures = 0;
  if (away) await comeBack(mirror, entry);
  while (!entry.stopped) {
    if (entry.phone.platform === 'ios') entry.view = viewOf(mirror, entry);
    // Apple's app shows one iPhone: the other would appear under the wrong name.
    if (entry.view === 'mirroring' && appleTaken(mirror, entry)) {
      entry.view = undefined;
      mirror.post(entry.phone.id, { kind: 'lost', text: 'Conecte o cabo para ver este iPhone: sem cabo, só um aparece por vez.' });
      await pause(mirror, entry, retryIn(failures++));
      continue;
    }
    const ending = await showPicture(mirror, entry);
    if (entry.stopped) return;
    if (ending.moved) continue;
    failures = ending.painted ? 0 : failures + 1;
    // An automator that does not open gives its place to Apple's app, unless that one is with another phone: it would show the wrong one.
    if (failures >= TRIES && entry.view === 'automator') entry.automatorFailed = !appleTaken(mirror, entry);
    mirror.post(entry.phone.id, lostFrame(failures, ending));
    await pause(mirror, entry, retryIn(failures));
    await comeBack(mirror, entry);
  }
}
