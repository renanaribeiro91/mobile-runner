// @ts-check
import { createRecentRecord } from '../../../../../shared/files/content/recent-record.mjs';
import { FILE, KEEP } from './saved-phones.constants.mjs';

/** @typedef {import('../../../domain/mirroring/mirrored-phones.mjs').SavedPhone} SavedPhone */

/** The phones already shown on this computer, the latest first, until the person forgets one. @param {string} root */
export function createSavedPhones(root) {
  /** @type {ReturnType<typeof createRecentRecord<Omit<SavedPhone, 'id'> & { at: number }>>} */
  const { read, update } = createRecentRecord({ file: FILE, keep: KEEP, at: entry => entry.at });
  return {
    /** @returns {Promise<SavedPhone[]>} */
    list: async () => Object.entries(await read(root)).sort(([, a], [, b]) => b.at - a.at).map(([id, { platform, name }]) => ({ id, platform, name })),
    /** @param {SavedPhone} phone */
    add: ({ id, platform, name }) => update(root, known => { known[id] = { platform, name, at: Date.now() }; }),
    /** @param {string} id */
    forget: id => update(root, known => { delete known[id]; }),
  };
}
