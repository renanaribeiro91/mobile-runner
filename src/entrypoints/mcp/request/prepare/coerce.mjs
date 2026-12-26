// @ts-check
import { fold } from '../../../../shared/domain/values/choice/resolution.mjs';
import { CLAMPED, ENUM_WORDS, FIELD_WORDS, NO, YES } from './spoken-words.constants.mjs';
import { MIN_ALIAS } from './coerce.constants.mjs';

/** A value in the form the field takes, or why it cannot be read. @typedef {{ value: any } | { bad: string }} Read */

export const isObject = (/** @type {unknown} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The field of the tool that a written name means. @param {string} key @param {Record<string, any>} properties */
export function targetField(key, properties) {
  if (key in properties) return key;
  const folded = fold(key);
  return Object.keys(properties).find(name => fold(name) === folded) ?? Object.keys(properties).find(name => /** @type {string[]} */ (/** @type {any} */ (FIELD_WORDS)[name] ?? []).some(word => fold(word) === folded));
}

/** An enum value for what was said: the option itself or one of its words, whole; failing that, the longest word of one option that the phrase contains, and only when no other option has one as long. @param {string} wanted @param {any[]} options */
function enumFor(wanted, options) {
  const words = (/** @type {any} */ option) => /** @type {string[]} */ (/** @type {any} */ (ENUM_WORDS)[option] ?? []).map(fold);
  const exact = options.find(option => fold(option) === wanted) ?? options.find(option => words(option).includes(wanted));
  if (exact !== undefined) return exact;
  const hits = options.map(option => ({ option, length: Math.max(0, ...words(option).filter(word => word.length >= MIN_ALIAS && wanted.includes(word)).map(word => word.length)) })).filter(hit => hit.length > 0);
  const longest = Math.max(0, ...hits.map(hit => hit.length));
  const best = hits.filter(hit => hit.length === longest);
  return best.length === 1 ? best[0].option : undefined;
}

/** @param {any} value @param {any} schema @returns {Read} */
function readEnum(value, schema) {
  const hit = enumFor(fold(value), schema.enum);
  return hit === undefined ? { bad: `"${value}" (opções: ${schema.enum.join(', ')})` } : { value: hit };
}

/** @param {any} value @param {any} schema @param {string} [field] @returns {Read} */
function readNumber(value, schema, field) {
  const number = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.').replace(/(ms|s|seg|segundos)$/i, ''));
  if (!Number.isFinite(number)) return { bad: `"${value}" (precisa ser um número)` };
  const whole = schema.type === 'integer' ? Math.round(number) : number;
  const inRange = Math.min(schema.maximum ?? Infinity, Math.max(schema.minimum ?? -Infinity, whole));
  if (inRange !== whole && !CLAMPED.has(field ?? '')) return { bad: `"${value}" (precisa estar entre ${schema.minimum ?? '−∞'} e ${schema.maximum ?? '∞'})` };
  return { value: inRange };
}

/** @param {any} value @returns {Read} */
function readBoolean(value) {
  if (typeof value === 'boolean') return { value };
  const word = fold(value);
  return YES.has(word) ? { value: true } : NO.has(word) ? { value: false } : { bad: `"${value}" (sim ou não)` };
}

/** @param {any} value @returns {Read} */
const readString = value => typeof value === 'string' ? { value } : isObject(value) || Array.isArray(value) ? { bad: 'precisa ser um texto' } : { value: String(value) };

/** @param {any} value @param {any} schema @param {string} [field] @returns {Read} */
function readList(value, schema, field) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\s*(?:,|;|\be\b)\s*/).filter(Boolean) : [value];
  const out = [];
  for (const item of list) { const done = coerce(item, schema.items, field); if ('bad' in done) return done; out.push(done.value); }
  return { value: out };
}

/** @param {any} value @param {any} schema @returns {Read} */
function readObject(value, schema) {
  if (typeof value === 'string' && schema.required?.length === 1) return { value: { [schema.required[0]]: value } };
  if (!isObject(value)) return { bad: 'precisa ser um objeto' };
  const out = /** @type {Record<string, any>} */ ({});
  for (const [key, item] of Object.entries(value)) {
    const field = targetField(key, schema.properties);
    if (!field) return { bad: `campo "${key}" (aceitos: ${Object.keys(schema.properties).join(', ')})` };
    const done = coerce(item, schema.properties[field], field);
    if ('bad' in done) return { bad: `${field}: ${done.bad}` };
    out[field] = done.value;
  }
  return { value: out };
}

/** What was written, in the type the field takes. @param {any} value @param {any} schema @param {string} [field] @returns {Read} */
export function coerce(value, schema, field) {
  if (!schema || schema.anyOf || schema.oneOf) return { value };
  if (schema.enum) return readEnum(value, schema);
  if (schema.type === 'integer' || schema.type === 'number') return readNumber(value, schema, field);
  if (schema.type === 'boolean') return readBoolean(value);
  if (schema.type === 'string') return readString(value);
  if (schema.type === 'array') return readList(value, schema, field);
  if (schema.type === 'object' && schema.properties) return readObject(value, schema);
  return { value };
}
