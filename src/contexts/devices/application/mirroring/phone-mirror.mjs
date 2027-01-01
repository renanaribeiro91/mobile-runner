// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { MAX_MIRRORED } from '../../domain/mirroring/mirrored-phones.constants.mjs';
import { phonesInReach } from '../../domain/mirroring/mirrored-phones.mjs';
import { followConnections, release } from './mirror-entries.mjs';
import { keepShown, look } from './mirror-keep.mjs';
import { mirrorRequest } from './mirror-request.mjs';

/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */

/**
 * The real phones shown side by side, with no project and no session. Each one lives alone: one that drops keeps its place and comes back by itself while the other goes on.
 * The picture comes from the same streams a session uses, and nothing is opened on the phone.
 * How an iPhone is seen is decided here (iphone-view.mjs), never asked.
 * `askWindow` runs in the window what a button there does, so the agent and the person get the same result.
 * @param {import('./phone-mirror.d.mts').MirrorSources & { askWindow: (request: { action: string, device?: string }) => Promise<any>, saved: import('./phone-mirror.d.mts').SavedPhones, reach?: (id: string) => Promise<boolean>, wait?: (ms: number) => Promise<unknown> }} deps
 */
export function createPhoneMirror({ askWindow, reach = async () => false, wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref()), ...sources }) {
  /** @type {import('./phone-mirror.d.mts').Mirror} */
  const mirror = { ...sources, reach, wait, shown: new Map(), asking: new Map(), seen: [], known: new Map() };
  const { shown } = mirror;

  return {
    /** What the agent asks for: `show`, `hide`, `capture`, `record_start` or `record_stop`. @param {{ action: string, device?: string }} request */
    control: request => mirrorRequest(mirror, askWindow, request),
    /** @param {{ look?: boolean }} [how] `look`: a person asked to search again, so the answer waits for the search */
    async phones(how) {
      const phones = await look(mirror, how);
      // Whoever asks again was told a phone came or went: one that is waiting to come back looks now.
      followConnections(mirror);
      return { limit: MAX_MIRRORED, ...phonesInReach(phones, await mirror.saved.list()) };
    },
    /** @param {string} id */
    async start(id) {
      const request = {};
      mirror.asking.set(id, request);
      const there = mirror.seen.find(item => item.id === id && item.ready) ?? (await look(mirror)).find(item => item.id === id);
      if (mirror.asking.get(id) !== request) return;
      mirror.asking.delete(id);
      const phone = there?.ready ? there : mirror.known.get(id) ?? there;
      if (!phone) throw new RunnerError('DEVICE_UNREACHABLE');
      if (!phone.ready) throw new RunnerError('VIEW_UNAVAILABLE', { reason: phone.missing });
      const before = shown.get(id);
      if (before) release(mirror, before);
      if (shown.size >= MAX_MIRRORED) throw new RunnerError('MIRROR_LIMIT', { limit: MAX_MIRRORED });
      /** @type {Shown} */
      const entry = { phone, stopped: false };
      shown.set(id, entry);
      // Saving it is for the next time: a full disk never stops the picture.
      if (there?.ready) void mirror.saved.add(phone).catch(() => {});
      void keepShown(mirror, entry, !there?.ready);
    },
    /** @param {string} id */
    stop(id) { mirror.asking.delete(id); const entry = shown.get(id); if (entry) release(mirror, entry); },
    stopAll() { mirror.asking.clear(); for (const entry of [...shown.values()]) release(mirror, entry); },
    /** Takes the phone out of the saved ones; showing it again saves it again. @param {string} id */
    forget: id => { mirror.known.delete(id); return mirror.saved.forget(id); },
    /** @param {string} id */
    has: id => shown.has(id),
  };
}
