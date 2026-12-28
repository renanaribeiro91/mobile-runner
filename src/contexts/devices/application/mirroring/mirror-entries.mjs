// @ts-check

/** @typedef {import('./phone-mirror.d.mts').Mirror} Mirror */
/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */
/** @typedef {import('./phone-mirror.d.mts').Stream} Stream */
/** @typedef {import('./phone-mirror.d.mts').Ending} Ending */

/** Takes the phone off the screen. @param {Mirror} mirror @param {Shown} entry */
export function release(mirror, entry) {
  entry.stopped = true;
  if (mirror.shown.get(entry.phone.id) === entry) mirror.shown.delete(entry.phone.id);
  entry.wake?.(); entry.finish?.({});
}

/** A phone whose cable was plugged or pulled is shown at once the way it can be seen now. @param {Mirror} mirror */
export function followConnections(mirror) {
  for (const entry of mirror.shown.values()) {
    const now = mirror.seen.find(phone => phone.id === entry.phone.id && phone.ready);
    if (now && now.connection !== entry.phone.connection) { entry.phone = now; if (entry.finish) { entry.finish({ moved: true }); continue; } }
    entry.wake?.();
  }
}
