import { fetchLocal } from '../../../../../shared/network/loopback.mjs';
import { mapAddressOf, originalPosition, parseSourceMap } from '../../../domain/inspector/source-map.mjs';
import { TIMEOUT_MS, BUDGET_MS, MAX_BYTES, MISS_MS, MAX_SCRIPTS } from './source-origin.constants.mjs';

/** The body as text, read only up to the limit: a larger one is left unread. */
async function readLimited(/** @type {Response} */ response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** `{ text, validator }`; with `known` (the validator of a copy already held) an unchanged file answers `{ same: true }` without a body. */
async function fetchText(/** @type {string} */ address, /** @type {string | undefined} */ known) {
  try {
    const response = await fetchLocal(address, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: known ? { [known.startsWith('W/') || known.startsWith('"') ? 'if-none-match' : 'if-modified-since']: known } : {} });
    if (response.status === 304) return { same: true };
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
    const text = await readLimited(response);
    return text === null ? null : { text, validator: response.headers.get('etag') ?? response.headers.get('last-modified') ?? undefined };
  } catch { return null; }
}

/**
 * Points the frames of a stack at the code the person wrote, through the source map the app's own server serves (file.map, or the address the script announces,
 * inline included). One resolver per session: a map is asked again with the validator the server gave (ETag or Last-Modified), so a rebuild is never read through an old map;
 * a script without one is asked again only after a while, and the whole answer waits at most a second. Only the session's own server is asked.
 * @param {{ fetchText?: (address: string, known?: string) => Promise<{ text?: string, validator?: string, same?: boolean } | null>, now?: () => number }} [options]
 */
export function createOriginResolver({ fetchText: get = fetchText, now = Date.now } = {}) {
  /** @type {Map<string, { at: number, validator?: string, map: any }>} */
  const maps = new Map();
  /** @type {Map<string, Promise<any>>} */
  const reading = new Map();
  async function load(/** @type {string} */ script, /** @type {{ validator?: string, map: any } | undefined} */ held) {
    const direct = await get(`${script}.map`, held?.validator);
    if (direct?.same) return held;
    if (direct?.text) return { validator: direct.validator, map: parseSourceMap(direct.text) };
    const body = (await get(script))?.text;
    const announced = body && mapAddressOf(body);
    if (!announced) return { map: null };
    if (announced.startsWith('data:')) {
      const [head, data = ''] = announced.split(/,(.*)/s);
      try { return { map: parseSourceMap(/;base64/i.test(head) ? Buffer.from(data, 'base64').toString('utf8') : decodeURIComponent(data)) }; } catch { return { map: null }; }
    }
    try { const text = (await get(new URL(announced, script).href))?.text; return { map: text ? parseSourceMap(text) : null }; } catch { return { map: null }; }
  }
  const mapOf = (/** @type {string} */ script) => {
    const known = maps.get(script);
    if (known && !known.map && !known.validator && now() - known.at < MISS_MS) return known.map;
    const running = reading.get(script);
    if (running) return running;
    const task = load(script, known?.map ? known : undefined).then(loaded => {
      maps.delete(script);
      maps.set(script, { at: now(), validator: loaded?.validator, map: loaded?.map ?? null });
      if (maps.size > MAX_SCRIPTS) maps.delete(/** @type {string} */ (maps.keys().next().value));
      return loaded?.map ?? null;
    }).finally(() => reading.delete(script));
    reading.set(script, task);
    return task;
  };
  return {
    /**
     * @param {any[]} frames @param {string | undefined} base the session's server address
     * @returns {Promise<any[]>}
     */
    async resolve(frames, base) {
      if (!base || !Array.isArray(frames)) return frames;
      let timer;
      const late = new Promise(resolve => { timer = setTimeout(resolve, BUDGET_MS, frames); });
      const work = Promise.all(frames.map(async frame => {
        let script;
        try { script = new URL(new URL(frame.url).pathname, base).href; } catch { return frame; }
        const origin = await Promise.resolve(mapOf(script)).then(map => map && originalPosition(map, frame.line, frame.column), () => null);
        return origin ? { ...frame, source: origin } : frame;
      }));
      return Promise.race([work, late]).finally(() => clearTimeout(timer));
    },
  };
}
