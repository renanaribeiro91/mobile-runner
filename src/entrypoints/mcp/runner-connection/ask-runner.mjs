// @ts-check
import { hear, route } from '../../../contexts/sessions/domain/plan/intents.mjs';
import { EXAMPLES } from '../../../contexts/sessions/domain/plan/intents.constants.mjs';
import { words } from '../../../shared/domain/values/choice/resolution.mjs';
import { asChoice } from '../request/projects/projects.mjs';
import { MEMORY_MS } from './ask-runner.constants.mjs';

/** The single entry tool: a phrase is routed to the tool it asks for, which reads the same phrase; a question left open is completed by the next answer. */

const text = (/** @type {string} */ value) => ({ content: [{ type: 'text', text: value }] });
const listing = (/** @type {string[]} */ items) => items.map(item => `- ${item}`).join('\n');

/** Phrases that only a project name makes clear ("roda a loja", "para a loja", "abre o app da loja no iphone"): the names are fetched only when naming a project would change the tool the words alone give. @param {string} phrase @param {(channel: string, payload: object) => Promise<any>} call */
async function routeOf(phrase, call) {
  const first = route(phrase);
  if (JSON.stringify(first) === JSON.stringify(route(phrase, { projectWords: new Set(words(phrase)) }))) return first;
  const catalog = /** @type {any[]} */ (await call('catalog.list', {}));
  return route(phrase, { projectWords: new Set(catalog.map(asChoice).flatMap(({ id, name, folder }) => [id, name, folder].flatMap(name => words(name))).filter(word => word.length > 3)) });
}

/** The value an answer gives for the field a question was about: what the tool's words hear in it, or the words themselves. @param {string} tool @param {string} field @param {string} answer */
function valueFor(tool, field, answer) {
  const { slots, fields } = hear(tool, answer);
  const heard = /** @type {Record<string, unknown>} */ ({ ...slots, ...fields })[field];
  return heard === undefined || (Array.isArray(heard) && !heard.length) ? answer : heard;
}

/**
 * @param {{ say?: string, confirm?: string }} args @param {(channel: string, payload: object) => Promise<any>} call
 * @param {{ invoke: (name: string, given: any) => Promise<{ result: any, ask?: any, args?: Record<string, any> }>, toolOf: (name: string) => any, connection: { memory?: any } }} deps
 */
export async function askRunner(args, call, { invoke, toolOf, connection }) {
  const said = String(args.say ?? '').trim();
  const memory = connection.memory && Date.now() - connection.memory.at < MEMORY_MS ? connection.memory : null;
  connection.memory = null;
  if (!said) return text(`O que a pessoa pediu? Diga com as palavras dela, por exemplo:\n${listing(EXAMPLES)}`);
  let found = await routeOf(said, call);
  let spoken = said;
  /** @type {string} */
  let tool;
  /** @type {Record<string, any>} */
  let given;
  if (memory?.ask && 'none' in found) { tool = memory.tool; given = { ...memory.given, [memory.ask.field]: valueFor(memory.tool, memory.ask.field, said) }; }
  else {
    if (memory?.choices && !('tool' in found)) { spoken = `${memory.say} ${said}`; found = await routeOf(spoken, call); }
    if ('none' in found) return text(`Não entendi "${said}". Dá para pedir, por exemplo:\n${listing(EXAMPLES)}`);
    if ('many' in found) {
      connection.memory = { say: spoken, choices: found.many, at: Date.now() };
      return text(`"${said}" pode ser mais de uma coisa:\n${listing(found.many.map(name => `${toolOf(name).annotations.title} (${name})`))}\nQual delas? Diga de outro jeito, com mais detalhe, e chame runner_ask de novo.`);
    }
    tool = found.tool;
    given = { say: spoken };
  }
  if (args.confirm && 'confirm' in toolOf(tool).inputSchema.properties) given.confirm = args.confirm;
  const { result, ask, args: understood } = await invoke(tool, given);
  if (ask) connection.memory = { tool, given: understood ?? given, ask, at: Date.now() };
  return { ...result, content: [{ type: 'text', text: `Entendi: ${toolOf(tool).annotations.title} (${tool}).` }, ...result.content] };
}
