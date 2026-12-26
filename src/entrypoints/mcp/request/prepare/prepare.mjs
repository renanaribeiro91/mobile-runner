// @ts-check
import { optionsFor } from './field-options.mjs';
import { question } from '../question/form-question.mjs';
import { NATIVE_SAY } from './spoken-words.constants.mjs';
import { readFields, readPhrase } from './read-request.mjs';
import { settleProject, settleLinks, settleSpokenEnvironment, settleDefaults, settleNamedDevice, settleDevice, settleSession } from './settle-request.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call */
/** @typedef {import('../question/ask.mjs').Ask} Ask */
/** @typedef {import('./read-request.mjs').Asked} Asked */
/** @typedef {import('./read-request.mjs').Request} Request */

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function askMissing({ tool, properties, call, args }) {
  const missing = /** @type {string[]} */ ([...(tool.inputSchema.required ?? []), ...(tool.requiredWhen?.(args) ?? [])]).filter(field => (args[field] === undefined || (Array.isArray(args[field]) && !args[field].length)) && !(field === 'say'));
  const oneOf = tool.inputSchema.oneOf && !args.say && !(args.kind && args.op) ? ['say (o pedido em palavras) ou kind e op'] : [];
  if (missing.length || oneOf.length) {
    const found = await Promise.all(missing.map(field => optionsFor(field, properties[field], args, call, tool)));
    const only = missing.length === 1 && !oneOf.length ? { field: missing[0], options: found[0].options ?? [] } : undefined;
    return { question: question(tool, [...missing.map(field => `falta ${field}`), ...oneOf.map(item => `falta ${item}`)], found.flatMap(item => item.lines)), ask: only };
  }
  return undefined;
}

/** In this order: each one reads what the ones before settled. */
const STEPS = [settleProject, settleLinks, settleSpokenEnvironment, settleDefaults, settleNamedDevice, settleDevice, settleSession, askMissing];

/**
 * The arguments the tool takes, with notes to say what was assumed, or the reply (a question) when something is missing or unusable.
 * @param {any} tool @param {Record<string, any>} given @param {Call} call
 * @returns {Promise<{ args: Record<string, any>, notes: string[] } | { reply: string, args?: Record<string, any>, ask?: Ask }>}
 */
export async function prepare(tool, given, call) {
  /** @type {Request} */
  const request = { tool, properties: tool.inputSchema.properties, call, args: {}, notes: [], spokenEnvironment: false, isRun: tool.name === 'session_run' };
  const { args, notes } = request;
  const problems = readFields(request, given);
  if (problems.length) return { reply: question(tool, problems) };
  if (typeof args.say === 'string') request.phrase = args.say;
  if (request.phrase !== undefined && !NATIVE_SAY.has(tool.name)) readPhrase(request, request.phrase);
  for (const step of STEPS) {
    const asked = await step(request);
    if (asked) return { reply: asked.question, args: { ...args }, ...(asked.ask && asked.ask.options.length > 1 ? { ask: asked.ask } : {}) };
  }
  return { args, notes };
}
