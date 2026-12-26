// @ts-check
import { optionList, resolveTerm } from '../../../../shared/domain/values/choice/resolution.mjs';

/** @typedef {import('../../../../shared/domain/values/choice/resolution.mjs').Named} Named */
/** @typedef {{ field: string, options: Named[] }} Ask */

/** The person or the agent must act before the run can go on; `message` says what, `ask` names the field and the real options when one choice is enough. */
export class Stop extends Error {
  /** @param {string} message @param {Ask} [ask] */
  constructor(message, ask) { super(message); this.ask = ask; }
}

/** A term the person used that names one item, or the question that names the options; a name that matches nothing clearly is asked, never guessed. @param {string} kind @param {string} term @param {Named[]} items @param {string} field */
export function pick(kind, term, items, field) {
  const found = resolveTerm(term, items);
  if ('item' in found) return found.item;
  if ('many' in found) throw new Stop(`${kind} "${term}" combina com mais de um: ${optionList(found.many)}. Qual deles?`, { field, options: found.many });
  throw new Stop(`${kind} "${term}" não existe.${items.length ? ` Opções: ${optionList(items)}.` : ''}`, items.length > 1 ? { field, options: items } : undefined);
}

/** The value, or the question that stopped it, for a tool that asks instead of failing. @template T @param {() => Promise<T>} resolve @returns {Promise<{ id: T } | { question: string, ask?: Ask }>} */
export async function orQuestion(resolve) {
  try { return { id: await resolve() }; }
  catch (error) { if (error instanceof Stop) return { question: error.message, ask: error.ask }; throw error; }
}
