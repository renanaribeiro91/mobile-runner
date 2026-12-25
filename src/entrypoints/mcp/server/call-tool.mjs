// @ts-check
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { optionList } from '../../../shared/domain/values/resolution.mjs';
import { agentMessages } from './agent-messages.constants.mjs';
import { FORM_CODES, formQuestion } from '../request/form-question.mjs';
import { prepare } from '../request/prepare.mjs';
import { text } from './tool-kit.mjs';

/** @param {unknown} error */
export function toolFailure(error) {
  const code = /** @type {any} */ (error)?.code;
  const known = typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,100}$/.test(code) ? code : 'RUNNER_IO_FAILURE';
  if (known === 'AGENT_CONTROL_OFF') return text(agentMessages.AGENT_CONTROL_OFF);
  // Without a known cause the detail and where to look next say more than the catalog's sentence.
  const explained = known === 'RUNNER_IO_FAILURE' ? undefined : agentMessages[/** @type {keyof typeof agentMessages} */ (known)] ?? /** @type {Record<string, string>} */ (errorMessages)[known];
  const detail = String(/** @type {any} */ (error)?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const message = explained ?? `O Runner não conseguiu concluir a operação${detail ? ` (${detail})` : ''}. Confira com runner_status e tente de novo; se repetir, veja a causa em session_summary da sessão.`;
  const reason = typeof /** @type {any} */ (error)?.reason === 'string' ? /** @type {any} */ (error).reason : '';
  const cause = typeof /** @type {any} */ (error)?.cause === 'string' ? /** @type {any} */ (error).cause : '';
  return { isError: true, content: [{ type: 'text', text: `${known}: ${message}${reason ? ` Motivo: ${reason}` : ''}${cause ? ` Causa: ${cause}` : ''}` }] };
}
/** What the agent reads when one choice is missing: a short title and a plain question. @type {Record<string, string>} */
const PICK_TEXT = { project: 'Qual projeto?', environment: 'Em qual ambiente?', platform: 'Em qual plataforma?', device: 'Em qual aparelho?', variant: 'Qual variante do app?', ref: 'Qual branch ou tag?', session: 'Qual sessão?' };
/** @typedef {import('../tools/tool.d.mts').ToolDefinition} ToolDefinition @typedef {import('../tools/tool.d.mts').Call} Call @typedef {import('../tools/tool.d.mts').Connection} Connection */

/** The question as plain text: one line, the real options numbered with the exact value to send back, and what the agent does next. @param {{ field: string, options: { id: string, name?: string, folder?: string }[] }} ask @param {string} question */
function questionText(ask, question) {
  const understood = /^(?:Entendi: [^.]+\.)/.exec(question)?.[0];
  const prompt = PICK_TEXT[ask.field];
  const list = optionList(ask.options);
  const first = prompt && /^(Para \S+ falta acertar|Entendi:|Falta )/.test(question) ? [understood, /Falta [^.]+\. ("[^"]+" [^.]+\.)/.exec(question)?.[1], prompt].filter(Boolean).join(' ') : question.split('\n')[0].replace(`: ${list}`, '').replace(/\s+([.?])/g, '$1');
  const named = ask.options.map(option => option.name || option.folder || option.id);
  const lines = ask.options.map((option, at) => `${at + 1}. ${named.filter(name => name === named[at]).length > 1 ? `${named[at]} (${option.id})` : named[at]} - ${ask.field}: ${JSON.stringify(ask.field === 'sessions' ? [option.id] : option.id)}`);
  return `${first}\n${lines.join('\n')}\nPergunte à pessoa com a sua ferramenta de pergunta e chame de novo com o valor da resposta.`;
}
/**
 * One tool call end to end: the words and fields are understood, the tool runs, and a question with real options comes back as plain text.
 * `ask` in the outcome tells a router which field the question is about, so the next answer only completes it.
 * @param {ToolDefinition} tool @param {any} given @param {Call} call @param {string} version @param {Connection} connection
 * @returns {Promise<{ result: any, ask?: { field: string, options: { id: string, name?: string }[] }, args?: Record<string, any> }>}
 */
export async function callTool(tool, given, call, version, connection) {
  const prepared = await prepare(tool, given, call);
  /** @type {{ result: any, ask?: any, args?: Record<string, any> }} */
  let outcome;
  if ('reply' in prepared) outcome = { result: text(prepared.reply), ask: prepared.ask, args: prepared.args };
  else {
    try {
      const { ask, ...result } = await tool.run(prepared.args, call, version, connection);
      outcome = { result: prepared.notes.length ? { ...result, content: [{ type: 'text', text: prepared.notes.join(' ') }, ...result.content] } : result, ask, args: prepared.args };
    } catch (error) {
      if (!FORM_CODES.has(/** @type {any} */ (error)?.code)) throw error;
      outcome = { result: text(await formQuestion(tool, error, call, given)), args: prepared.args };
    }
  }
  if (!outcome.ask) return outcome;
  return { ...outcome, result: { ...outcome.result, content: [{ type: 'text', text: questionText(outcome.ask, outcome.result.content[0]?.text ?? '') }, ...outcome.result.content.slice(1)] } };
}
