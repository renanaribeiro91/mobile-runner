// @ts-check
import { safe, safeBody, safeValue } from '../../logs/privacy/private-text.mjs';
import { jsonValue } from '../session/session-report.mjs';
import { BODY_CHARS, OBJECT_CHARS } from './step-by-step.constants.mjs';

/** A line under a step; `object` is what came inside it, written below the line. @typedef {string | { text: string, object: string }} Note */

const cut = (/** @type {string} */ text) => text.length > BODY_CHARS ? `${text.slice(0, BODY_CHARS)}…` : text;
/** The start of an object, enough to fill what the file shows: a huge answer costs the same as a small one. @param {unknown} value @param {{ items: number }} left @returns {unknown} */
function startOf(value, left) {
  if (typeof value === 'string') return value.slice(0, OBJECT_CHARS * 2);
  if (!value || typeof value !== 'object') return value;
  const kept = [];
  for (const [name, item] of Object.entries(value)) { if (left.items-- <= 0) break; kept.push([name, startOf(item, left)]); }
  return Array.isArray(value) ? kept.map(([, item]) => item) : Object.fromEntries(kept);
}
/** An object as the file shows it: open, one field per line. Only what the Logs keep whole is cut. @param {unknown} value @param {boolean} [logged] */
function objectText(value, logged = true) {
  const text = JSON.stringify(safeValue(logged ? startOf(value, { items: OBJECT_CHARS }) : value), null, 2);
  return logged && text.length > OBJECT_CHARS ? `${text.slice(0, OBJECT_CHARS)}\n… cortado aqui; o objeto inteiro está nos Logs da sessão` : text;
}
/** What the server answered: the object, or the text when it is not one. @param {string} body @returns {Note} */
export function answerNote(body) { const value = jsonValue(body); return value === undefined ? `Resposta: ${cut(safeBody(body))}` : { text: 'Resposta:', object: objectText(value) }; }
/** An event the app told an analytics service, with what goes inside it; `logged` when the Logs keep it too. @param {import('../analytics/analytics-events.mjs').AnalyticsEvent} event @param {boolean} logged @returns {Note} */
export const analyticsNote = ({ name, data }, logged) => data ? { text: `Analytics: ${safe(name)}`, object: objectText(data, logged) } : `Analytics: ${safe(name)}`;
