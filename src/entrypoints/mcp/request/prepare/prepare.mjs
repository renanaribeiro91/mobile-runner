// @ts-check
import { hear, slotsOf } from '../../../../contexts/sessions/domain/plan/intents.mjs';
import { fold, label, optionList, resolveTerm } from '../../../../shared/domain/values/choice/resolution.mjs';
import { coerce, isObject, targetField } from './coerce.mjs';
import { deviceNamedIn, isPhysical, resolveDevice } from '../devices/devices.mjs';
import { optionsFor } from './field-options.mjs';
import { question } from '../question/form-question.mjs';
import { defaultEnvironment, onlyPlatform } from '../projects/project-platforms.mjs';
import { projectInPhrase, resolveProject } from '../projects/projects.mjs';
import { resolveSession } from '../run/sessions.mjs';
import { NATIVE_SAY, SUBJECT_DEVICE } from './spoken-words.constants.mjs';

/**
 * What an agent may write instead of the exact field names and values of a tool: the request is understood or answered with a question, never an error.
 * @typedef {import('../../tools/catalog/tool.d.mts').Call} Call
 * @typedef {import('../question/ask.mjs').Ask} Ask
 * @typedef {{ question: string, ask?: Ask }} Asked the question that must be answered before the tool runs
 * @typedef {{ tool: any, properties: Record<string, any>, call: Call, args: Record<string, any>, notes: string[], phrase?: string, spokenEnvironment: boolean, isRun: boolean }} Request
 */

/** The fields as written, each in the name and type the tool takes; what cannot be read comes back as a problem. @param {Request} request @param {any} given */
function readFields({ properties, args, notes }, given) {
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
function readPhrase(request, phrase) {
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

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleProject({ tool, properties, call, args, notes, phrase }) {
  if (!('project' in properties) || ['session_link', 'session_run'].includes(tool.name) || 'session' in properties) return undefined;
  if (!args.project && phrase) args.project = await projectInPhrase(phrase, call);
  if (args.project) {
    const found = await resolveProject(args.project, call);
    if ('question' in found) return found;
    if (found.id !== args.project) notes.push(`Usei o projeto ${found.id} para "${args.project}".`);
    args.project = found.id;
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleLinks({ properties, call, args, isRun }) {
  if (!('linkTo' in properties) || isRun || !args.linkTo) return undefined;
  for (const link of args.linkTo) {
    const found = await resolveProject(link.project, call);
    if ('question' in found) return found;
    link.project = found.id;
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleSpokenEnvironment({ tool, properties, call, args, spokenEnvironment }) {
  if (!spokenEnvironment || !args.project) return undefined;
  const { options = [] } = await optionsFor('environment', properties.environment, args, call, tool);
  const found = resolveTerm(args.environment, options);
  if ('item' in found) args.environment = found.item.id;
  else return { question: `O ambiente "${args.environment}" não existe em ${args.project}. Ambientes: ${optionList(options)}. Qual deles?`, ask: { field: 'environment', options } };
  return undefined;
}

/** Whether the tool needs this field and nobody said it. @param {Request} request @param {string} field */
const fillsIn = ({ tool, properties, args }, field) => field in properties && args.project && !args[field] && (tool.inputSchema.required?.includes(field) || tool.fillsEnvironment);

/** The platform and the environment nobody has to be asked about. @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleDefaults(request) {
  const { tool, properties, call, args, notes } = request;
  if (fillsIn(request, 'platform')) {
    const onlyOne = await onlyPlatform(args.project, properties.platform, call);
    if (onlyOne) { args.platform = onlyOne; notes.push(`Usei a plataforma ${onlyOne}, a única do projeto.`); }
  }
  if (fillsIn(request, 'environment')) {
    const { options = [] } = await optionsFor('environment', properties.environment, args, call, tool);
    const chosen = defaultEnvironment(options);
    if (chosen) { args.environment = chosen.id; notes.push(`Usei o ambiente ${label(chosen)}, ${options.length === 1 ? 'o único' : 'o de desenvolvimento'}.`); }
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleNamedDevice({ tool, properties, call, args, notes, phrase }) {
  if (!SUBJECT_DEVICE.has(tool.name) || args.device || !phrase) return undefined;
  const named = await Promise.all((['android', 'ios'].includes(args.platform) ? [args.platform] : ['android', 'ios']).map(async platform => ({ platform, device: await deviceNamedIn(phrase, platform, call) })));
  const [only, ...others] = named.filter(item => item.device);
  if (only && !others.length) { args.device = only.device; if (!args.platform && 'platform' in properties) args.platform = only.platform; }
  else if (tool.deviceFits && ['android', 'ios'].includes(args.platform)) {
    const physical = slotsOf(phrase).device;
    const fits = /** @type {any[]} */ (await call('devices.list', { platform: args.platform }).catch(() => [])).filter(device => tool.deviceFits(device) && (physical === 'físico' ? isPhysical(device) : physical ? !isPhysical(device) : true));
    if (fits.length === 1) { args.device = fits[0].id; notes.push(`Usei o aparelho ${fits[0].name ?? fits[0].id}, o único que serve.`); }
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleDevice({ properties, call, args, isRun }) {
  if (!('device' in properties) || isRun || !args.device || !['android', 'ios'].includes(args.platform)) return undefined;
  const found = await resolveDevice(args.device, args.platform, call);
  if ('question' in found) return found;
  args.device = found.id;
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
async function settleSession({ tool, properties, call, args, notes, phrase, isRun }) {
  if (!('session' in properties) || isRun || (tool.sessionOptional && !args.session && args.project)) return undefined;
  const found = await resolveSession(args.session, call, phrase, tool.sessionPools);
  if ('question' in found && (!tool.sessionOptional || args.session)) return found;
  if ('id' in found) { if (found.note) notes.push(found.note); args.session = found.id; }
  return undefined;
}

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
