// @ts-check
import { isRunnerEndpointUrl } from '../../../shared/domain/network/network-endpoint.mjs';

const parsed = (/** @type {string | null | undefined} */ value) => { try { return new URL(value ?? ''); } catch { return null; } };
/** The project's server, by the name the person knows this computer by. @param {string | undefined} serverUrl */
const serverOf = serverUrl => { const url = parsed(serverUrl); if (url?.hostname === '127.0.0.1') url.hostname = 'localhost'; return url; };
const moved = (/** @type {URL} */ url, /** @type {URL} */ to) => `${to.origin}${url.pathname}${url.search}${url.hash}`;

/** The address of a page this computer serves, as the project calls it (`http://localhost:4200/...`), however the device reaches it; any other address is shown as it is. @param {string | null | undefined} url @param {string} [serverUrl] */
export function computerAddress(url, serverUrl) {
  const page = parsed(url), server = serverOf(serverUrl);
  return page && server && isRunnerEndpointUrl(`${page.origin}/`) ? moved(page, server) : url ?? null;
}

/** The way back: an address of the project typed by the person, as the device reaches it now (`pageUrl`, where its page is). @param {string | undefined} typed @param {string} [serverUrl] @param {string | null} [pageUrl] */
export function deviceAddress(typed, serverUrl, pageUrl) {
  const asked = serverOf(typed?.trim()), server = serverOf(serverUrl), page = parsed(pageUrl);
  return asked && server && page && asked.origin === server.origin && isRunnerEndpointUrl(`${page.origin}/`) ? moved(asked, page) : typed;
}
