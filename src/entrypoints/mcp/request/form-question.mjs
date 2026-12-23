// @ts-check
import { missingSession } from './sessions.mjs';

/** @typedef {import('../tools/tool.d.mts').Call} Call */

/** @param {any} tool */
const fieldsText = tool => Object.keys(tool.inputSchema.properties).map(name => `${name}${tool.inputSchema.required?.includes(name) ? ' (obrigatório)' : ''}`).join(', ') || 'nenhum';

/** The reply for a request that can't go on: what is missing or unusable, with the real options. @param {any} tool @param {string[]} problems @param {string[]} [help] */
export const question = (tool, problems, help = []) => `Para ${tool.name} falta acertar: ${problems.join('; ')}.${help.length ? `\n${help.join('\n')}` : ''}\nCampos: ${fieldsText(tool)}. Responda com o que falta e chame ${tool.name} de novo.`;

/** A form mistake the tool itself found (a code the person never sees as a failure): said as a question. @param {any} tool @param {any} error @param {Call} call @param {any} [given] */
export async function formQuestion(tool, error, call, given) {
  if (error?.code === 'SESSION_NOT_FOUND') return missingSession(tool, given, call);
  const reason = typeof error?.reason === 'string' ? ` ${error.reason}` : '';
  return question(tool, [`o pedido não bastou para ${tool.name}${reason}`]);
}
export const FORM_CODES = new Set(['ARGUMENT_INVALID', 'COMMAND_INVALID', 'DEVICE_SELECTION_REQUIRED', 'SESSION_NOT_FOUND']);
