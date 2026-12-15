// @ts-check
/** Loads of the app's page within this span, and how many of them, that mean it is reloading on its own rather than being used. */
export const RELOAD_WINDOW_MS = 10_000;
export const RELOAD_LIMIT = 6;

/**
 * Follows the loads of the app's page and says once per burst when it reloads on its own (an app that never opens).
 * A burst ends after a quiet window; the next one is reported again.
 */
export function createReloadWatch({ windowMs = RELOAD_WINDOW_MS, limit = RELOAD_LIMIT } = {}) {
  /** @type {number[]} */
  let loads = [];
  let urls = [];
  let reported = false;
  return {
    /** @param {number} at @returns {number | null} the number of loads in the window, when this load makes it a loop not yet reported */
    load(at, url) {
      if (loads.length && at - loads[loads.length - 1] > windowMs) reported = false;
      const keep = loads.map(time => at - time <= windowMs);
      urls = [...urls.filter((_, index) => keep[index]), url];
      loads = [...loads.filter((_, index) => keep[index]), at];
      if (reported || loads.length < limit) return null;
      reported = true;
      return loads.length;
    },
    /** The addresses of the loads still in the window, oldest first. */
    recent() { return [...urls]; },
  };
}

/**
 * The most probable cause of a reload loop from what the Runner saw: the console's last error (a blocked script, a failed request, a service worker)
 * and the addresses the page kept going to. Returns a short sentence for the person and the facts for the log.
 * @param {{ urls?: (string | undefined)[], lastError?: string }} seen
 * @returns {{ cause: 'CSP' | 'NETWORK' | 'SERVICE_WORKER' | 'SAME_ADDRESS' | 'ADDRESSES' | 'UNKNOWN', text: string, last?: string, distinct: number }}
 */
export function reloadLoopCause({ urls = [], lastError = '' } = {}) {
  const known = urls.filter(Boolean);
  const distinct = new Set(known).size;
  const last = known.at(-1);
  const error = String(lastError);
  const where = last ? ` (último endereço: ${last})` : '';
  if (/content security policy|refused to (load|connect|execute)|\bCSP\b/i.test(error)) return { cause: 'CSP', distinct, last, text: `o app pede algo que a política de segurança dele (CSP) bloqueia${where}.` };
  if (/service ?worker|ngsw|SwUpdate/i.test(error)) return { cause: 'SERVICE_WORKER', distinct, last, text: `o service worker do app pode estar servindo uma versão antiga e recarregando a página${where}.` };
  if (/failed to fetch|networkerror|ERR_[A-Z_]+|CORS|access-control|blocked by/i.test(error)) return { cause: 'NETWORK', distinct, last, text: `uma chamada de rede que o app faz ao abrir falha e ele recarrega${where}.` };
  if (known.length > 1 && distinct === 1) return { cause: 'SAME_ADDRESS', distinct, last, text: `a página redireciona sempre para o mesmo endereço${where}.` };
  if (distinct > 1) return { cause: 'ADDRESSES', distinct, last, text: `a página alterna entre ${distinct} endereços${where}.` };
  return { cause: 'UNKNOWN', distinct, last, text: `o console não mostra o motivo${where}.` };
}
