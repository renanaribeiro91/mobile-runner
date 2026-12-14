// @ts-check
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../domain/errors.mjs';

const MAX_ENTRIES = 10;
export const GRANT_TTL_MS = 2 * 60 * 1000;

/**
 * What an agent may do only with the person's yes. `require(key, confirm, request)` passes once for a `confirm` code the person granted for that same `key`;
 * otherwise it tells the window (`ask({ id, ...request })`) and throws `CONFIRMATION_REQUIRED` with the code. `grant(id)` is the yes, `deny(id)` the no.
 * A granted code lasts two minutes and is spent by its first use; at most ten requests and ten grants are kept.
 * @param {{ ask?: (request: any) => void, now?: () => number, newToken?: () => string }} [deps]
 */
export function createApprovals({ ask, now = Date.now, newToken = randomUUID } = {}) {
  /** @type {Map<string, { id: string, key: string, request: any }>} */
  const asked = new Map();
  /** @type {Map<string, { key: string, until: number }>} */
  const granted = new Map();
  const trim = (/** @type {Map<string, any>} */ map) => { while (map.size > MAX_ENTRIES) map.delete(/** @type {string} */ (map.keys().next().value)); };
  return {
    require(/** @type {string} */ key, /** @type {string | undefined} */ confirm, /** @type {{ op: string }} */ request) {
      const grant = confirm ? granted.get(confirm) : undefined;
      if (grant?.key === key) { granted.delete(/** @type {string} */ (confirm)); if (grant.until > now()) return; }
      const pending = [...asked.values()].find(item => item.key === key) ?? { id: newToken(), key, request };
      asked.delete(pending.id);
      asked.set(pending.id, pending);
      trim(asked);
      ask?.({ id: pending.id, ...request });
      throw new RunnerError('CONFIRMATION_REQUIRED', { op: request.op, key, id: pending.id, reason: `O pedido está na janela do Runner. Quando a pessoa permitir, repita com confirm igual a ${pending.id}.` });
    },
    /** The person said yes: the request's id becomes the code that passes `require` once. */
    grant(/** @type {string} */ id) {
      const request = asked.get(id);
      if (!request) throw new RunnerError('ARGUMENT_INVALID');
      asked.delete(id);
      granted.set(id, { key: request.key, until: now() + GRANT_TTL_MS });
      trim(granted);
      return { granted: true };
    },
    /** The person said no: the request goes away and its id never becomes a code. */
    deny(/** @type {string} */ id) { asked.delete(id); return { granted: false }; },
  };
}
