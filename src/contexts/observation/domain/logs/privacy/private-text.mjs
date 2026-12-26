// @ts-check
import { sanitizeLogEvent } from '../../../../../shared/text/secrets/sanitize.mjs';
import { plain } from '../../report/session/session-report.mjs';
import { DOCUMENT_DIGITS, EMAIL, HARMLESS_DIGITS, LONG_DIGITS, MOMENTS, PRIVATE_NAME } from './private-text.constants.mjs';
// What goes to a ticket is read by people outside the team: it never identifies or authenticates someone.

/** A person's document or phone inside a screen text never reaches the file. */
export const safe = (/** @type {string | undefined} */ text) => plain(String(text ?? '')).replace(LONG_DIGITS, '•••').replace(EMAIL, '•••').trim();
/** Text sent or answered by a server that is not an object, without what identifies or authenticates someone. */
export const safeBody = (/** @type {string} */ text) => safe(sanitizeLogEvent({ message: text }).message);

const safeText = (/** @type {string} */ text) => plain(sanitizeLogEvent({ message: text }).message).replace(LONG_DIGITS, digits => HARMLESS_DIGITS.test(digits) ? digits : '•••').replace(EMAIL, '•••');
const safeNumber = (/** @type {number} */ value) => Number.isInteger(value) && String(Math.abs(value)).length >= DOCUMENT_DIGITS && !(value > MOMENTS[0] && value < MOMENTS[1]) ? '•••' : value;

/** The same object, with every value that identifies or authenticates someone covered. @param {unknown} value @param {boolean} [hidden] @returns {unknown} */
export function safeValue(value, hidden = false) {
  if (Array.isArray(value)) return value.map(item => safeValue(item, hidden));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, safeValue(item, PRIVATE_NAME.test(name))]));
  if (hidden && value !== null && value !== '' && typeof value !== 'boolean') return '•••';
  return typeof value === 'string' ? safeText(value) : typeof value === 'number' ? safeNumber(value) : value;
}
