// @ts-check
import { NO_HTTPONLY } from '../../../domain/inspector/inspector-text.constants.mjs';
import { evaluate, read } from '../page/page-reading.mjs';
import { MAX_ITEMS, MAX_VALUE, ONLY_READABLE } from './storage.constants.mjs';

/** @typedef {import('../../../infrastructure/inspector/connection/hub.mjs').PageLink} PageLink */

const cookie = (/** @type {any} */ item, /** @type {number} */ expires) => ({ name: item.name, value: String(item.value).slice(0, MAX_VALUE), domain: item.domain, path: item.path, httpOnly: item.httpOnly, secure: item.secure, expires });

/** The cookies of a page, as far as each way of reaching it lets them be read. @param {(sessionId: string) => PageLink | undefined} webkitOf */
export function createCookieReader(webkitOf) {
  /** The page's whole cookie jar (HttpOnly included) from the Web Inspector connection, in the protocol's units; nothing when that connection is not attached or does not answer. */
  async function webkitCookies(/** @type {string} */ sessionId) {
    try {
      const answer = await webkitOf(sessionId)?.command('Page.getCookies', {});
      return Array.isArray(answer?.cookies) ? answer.cookies.slice(0, MAX_ITEMS).map((/** @type {any} */ item) => cookie(item, item.session ? -1 : item.expires / 1000)) : undefined;
    } catch { return undefined; }
  }

  async function protocolCookies(/** @type {PageLink} */ link) {
    try {
      const { cookies } = await link.command('Network.getCookies', { urls: [await evaluate(link, 'location.href')] });
      return Array.isArray(cookies) ? cookies.slice(0, MAX_ITEMS).map((/** @type {any} */ item) => cookie(item, item.expires)) : undefined;
    } catch { return undefined; }
  }

  async function cookiesOf(/** @type {string} */ sessionId, /** @type {PageLink} */ link, /** @type {string} */ via) {
    // The agent's own Network.getCookies only reads document.cookie: its answer would hide the jar of the Web Inspector.
    const whole = via === 'agent' ? undefined : await protocolCookies(link);
    if (whole) return { items: whole };
    const items = await read(link, `document.cookie.split('; ').filter(Boolean).map(function (pair) { var at = pair.indexOf('='); return { name: pair.slice(0, at), value: pair.slice(at + 1).slice(0, ${MAX_VALUE}) }; })`);
    const jar = via === 'agent' ? await webkitCookies(sessionId) : undefined;
    if (jar) return { items: [...jar, ...items.filter((/** @type {{ name: string }} */ item) => !jar.some((/** @type {{ name: string }} */ known) => known.name === item.name))].slice(0, MAX_ITEMS) };
    return { items, note: via === 'agent' ? NO_HTTPONLY : ONLY_READABLE };
  }

  return cookiesOf;
}
