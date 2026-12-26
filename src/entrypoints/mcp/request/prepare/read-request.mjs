// @ts-check
import { hear } from '../../../../contexts/sessions/domain/plan/intents.mjs';
import { fold } from '../../../../shared/domain/values/choice/resolution.mjs';
import { coerce, isObject, targetField } from './coerce.mjs';
import { question } from '../question/form-question.mjs';
import { SUBJECT_DEVICE } from './spoken-words.constants.mjs';

/**
 * What an agent may write instead of the exact field names and values of a tool: the request is understood or answered with a question, never an error.
 * @typedef {import('../../tools/catalog/tool.d.mts').Call} Call
 * @typedef {import('../question/ask.mjs').Ask} Ask
 * @typedef {{ question: string, ask?: Ask }} Asked the question that must be answered before the tool runs
 * @typedef {{ tool: any, properties: Record<string, any>, call: Call, args: Record<string, any>, notes: string[], phrase?: string, spokenEnvironment: boolean, isRun: boolean }} Request
 */

/** The fields as written, each in the name and type the tool takes; what cannot be read comes back as a problem. @param {Request} request @param {any} given */
export function readFields({ properties, args, notes }, given) {
  const problems = /** @type {string[]} */ ([]);
  for (const [key, value] of Object.entries(isObject(given) ? given : {})) {
    // An empty value is a real one to store (localStorage), not a missing field.
    if (value === undefined || value === null || (value === '' && key !== 'value')) continue;
    const field = targetField(key, properties);
    if (!field) { problems.push(`o campo "${key}" não existe aqui e não consegui ligá-lo a nenhum campo`); continue; }
    if (field in args) { problems.push(`"${key}" repete o campo ${field}`); continue; }
    const done = coerce(value, properties[field], field);
    if ('bad' in done) { problems.push(`${field}: ${done.bad}`); continue; }
    args[field] = done.value;
    if (field !== key && fold(field) !== fold(key)) notes.push(`Li "${key}" como ${field}.`);
  }
  return problems;
}

/** What the fields lack, from the person's words. @param {Request} request @param {string} phrase */
export function readPhrase(request, phrase) {
  const { tool, properties, args, notes } = request;
  delete args.say;
  const { slots, fields } = hear(tool.name, phrase);
  const heard = { platform: slots.platform, ref: slots.ref, device: SUBJECT_DEVICE.has(tool.name) ? undefined : slots.device, environment: slots.environment, port: slots.port, url: slots.url, ...(slots.path ? { ['file' in properties ? 'file' : 'path']: slots.path } : {}), ...fields };
  const understood = /** @type {string[]} */ ([]);
  for (const [field, words] of Object.entries(heard)) {
    // "Tudo" is everything this computer has: a list keeps only what the tool offers here.
    const offered = properties[field]?.items?.enum, value = Array.isArray(words) && offered ? words.filter(item => offered.includes(item)) : words;
    if (value === undefined || value === '' || (Array.isArray(value) && !value.length) || !(field in properties)) continue;
    const done = coerce(value, properties[field], field);
    if ('bad' in done) continue;
    const shown = typeof done.value === 'string' ? done.value : JSON.stringify(done.value);
    if (args[field] === undefined) { args[field] = done.value; understood.push(`${field} ${shown}`); if (field === 'environment') request.spokenEnvironment = true; }
    else if (JSON.stringify(args[field]) !== JSON.stringify(done.value)) notes.push(`Na frase vi ${field} ${shown}, mas o campo ${field} já diz outra coisa: vale o campo.`);
  }
  if (understood.length) notes.push(`Entendi da frase: ${understood.join('; ')}.`);
}
