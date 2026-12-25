// @ts-check
import { viewOf } from './mirror-view.mjs';

/** @typedef {import('./phone-mirror.d.mts').Mirror} Mirror */
/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */
/** @typedef {import('./phone-mirror.d.mts').Stream} Stream */
/** @typedef {import('./phone-mirror.d.mts').Ending} Ending */

/** Takes the phone off the screen. @param {Mirror} mirror @param {Shown} entry */
export function release(mirror, entry) {
  entry.stopped = true;
  if (mirror.shown.get(entry.phone.id) === entry) mirror.shown.delete(entry.phone.id);
  entry.wake?.(); entry.finish?.({});
  // Apple's app is free again: the phone that was waiting for it takes it.
  if (entry.view === 'mirroring') for (const other of mirror.shown.values()) other.wake?.();
  const agent = entry.agent;
  entry.agent = undefined;
  void Promise.resolve(agent?.stop()).catch(() => {});
}

/** A phone whose cable was plugged or pulled is shown at once the way it can be seen now. @param {Mirror} mirror */
export function followConnections(mirror) {
  for (const entry of mirror.shown.values()) {
    const now = mirror.seen.find(phone => phone.id === entry.phone.id && phone.ready);
    if (now && now.connection !== entry.phone.connection) { entry.phone = now; if (entry.finish) { letGo(entry, { keep: false }); continue; } }
    entry.wake?.();
  }
}

/** The switch of Agents changed: an iPhone seen the way it no longer allows is shown the other way. @param {Mirror} mirror */
export function followSwitch(mirror) {
  for (const entry of mirror.shown.values()) {
    if (entry.phone.platform !== 'ios') continue;
    if (mirror.automatorAllowed()) entry.automatorFailed = false;
    if (entry.finish && entry.view !== viewOf(mirror, entry)) letGo(entry, { keep: false }); else entry.wake?.();
  }
}

/** Ends the page's own agent on this phone and opens its picture again the way it can be shown now. @param {Shown} entry @param {{ keep?: boolean }} [options] */
export function letGo(entry, options) {
  const agent = entry.agent;
  entry.agent = undefined;
  void Promise.resolve(agent?.stop(options)).catch(() => {});
  entry.finish?.({ moved: true });
}
