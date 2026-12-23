// @ts-check
/** The addresses a session is shared at now: only these open outside. A share revoked while its answer was on the way does not come back. */
export function createActiveShares() {
  /** @type {Map<string, { url: string, expiresAt: number }>} */
  const active = new Map();
  /** @type {Map<string, number>} */
  const versions = new Map();
  return {
    version: (/** @type {string} */ id) => versions.get(id),
    revoke(/** @type {string} */ id) { active.delete(id); versions.set(id, (versions.get(id) ?? 0) + 1); },
    /** @param {string} id @param {number | undefined} version @param {any} result */
    accept(id, version, result) {
      const expiresAt = Date.parse(result.expiresAt);
      if (versions.get(id) === version && result.enabled && typeof result.url === 'string' && Number.isFinite(expiresAt) && expiresAt > Date.now()) active.set(id, { url: result.url, expiresAt });
    },
    allows: (/** @type {string} */ url) => [...active.values()].some(share => share.url === url && share.expiresAt > Date.now()),
    clear() { active.clear(); versions.clear(); },
  };
}
