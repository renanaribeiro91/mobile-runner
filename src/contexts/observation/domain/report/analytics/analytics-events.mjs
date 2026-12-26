// @ts-check
import { jsonValue } from '../session/session-report.mjs';
import { EVENT_DATA, EVENT_LISTS, EVENT_NAMES, PRODUCT_FIELDS } from './analytics-events.constants.mjs';

/** An event the app told an analytics service: its name and what goes inside it. @typedef {{ name: string, data?: Record<string, unknown> }} AnalyticsEvent */

const filled = (/** @type {Record<string, unknown>} */ data) => Object.keys(data).length ? data : undefined;

/** The event an object describes, whoever the service is; undefined when it names none. @param {any} value @returns {AnalyticsEvent | undefined} */
export function eventOf(value) {
  if (!value || typeof value !== 'object') return undefined;
  const key = EVENT_NAMES.find(name => typeof value[name] === 'string' && value[name]);
  if (!key) return undefined;
  const inside = EVENT_DATA.map(name => value[name]).find(data => data && typeof data === 'object');
  const { [key]: _name, ...rest } = value;
  return { name: value[key], data: filled(inside ?? rest) };
}

/** A product as Google writes it in an address: "idSKU1~nmCamisa~pr10". @param {string} text */
const productOf = text => Object.fromEntries(text.split('~').map(part => [PRODUCT_FIELDS[/** @type {'id'} */ (part.slice(0, 2))] ?? part.slice(0, 2), part.slice(2)]));

/** The event of a Google Analytics address: `ep.` holds texts and `epn.` numbers. @param {URLSearchParams} params @returns {AnalyticsEvent | undefined} */
function googleEvent(params) {
  const name = params.get('en') ?? params.get('event');
  if (!name) return undefined;
  /** @type {Record<string, unknown>} */
  const data = {};
  const items = [];
  for (const [key, value] of params) {
    if (key.startsWith('ep.')) data[key.slice(3)] = value;
    else if (key.startsWith('epn.')) data[key.slice(4)] = Number(value);
    else if (key === 'cu') data.currency = value;
    else if (/^pr\d+$/.test(key)) items.push(productOf(value));
  }
  if (items.length) data.items = items;
  return { name, data: filled(data) };
}

/** Every event a request to an analytics service carried, in its address or in its body. @param {string} query @param {string} [body] @returns {AnalyticsEvent[]} */
export function analyticsEvents(query, body = '') {
  const parsed = jsonValue(body);
  const list = Array.isArray(parsed) ? parsed : EVENT_LISTS.map(name => parsed?.[name]).find(Array.isArray) ?? [parsed];
  const inBody = parsed ? list.map(eventOf) : body.split('\n').map(line => googleEvent(new URLSearchParams(line.trim())));
  return [googleEvent(new URLSearchParams(query)), ...inBody].flatMap(event => event ? [event] : []);
}
