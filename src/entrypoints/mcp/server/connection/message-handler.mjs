// @ts-check
import { callTool, toolFailure } from '../calls/call-tool.mjs';
import { traceCall } from '../calls/call-trace.mjs';
import { formQuestion } from '../../request/question/form-question.mjs';
import { FORM_CODES } from '../../request/question/form-question.constants.mjs';
import { text } from '../kit/tool-kit.mjs';
import { findTool, tools } from '../../tools/catalog/catalog.mjs';
import { PROTOCOL_VERSION, INSTRUCTIONS } from './message-handler.constants.mjs';

/**
 * One JSON-RPC message in, the reply out (null for notifications). `connection` is what lasts across one client's calls: the question a router left open and how to ask the person.
 * @param {any} message @param {import('../../tools/catalog/tool.d.mts').Call} call @param {string} version @param {import('../../tools/catalog/tool.d.mts').Connection} [connection]
 */
export async function handleMessage(message, call, version, connection = {}) {
  const id = message?.id;
  const reply = (/** @type {object} */ body) => ({ jsonrpc: '2.0', id, ...body });
  if (id === undefined || id === null) return null;
  if (message.method === 'initialize') {
    connection.client = message.params?.clientInfo?.name;
    // The Claude profile this connection runs in, so the Runner keeps its Copiloto and its MCP link current there too; the Runner may be closed, which is fine.
    void call('agents.profile', { configDir: process.env.CLAUDE_CONFIG_DIR ?? '' }).catch(() => {});
    return reply({ result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'mobile-runner', version }, instructions: INSTRUCTIONS } });
  }
  if (message.method === 'ping') return reply({ result: {} });
  if (message.method === 'tools/list') return reply({ result: { tools: tools.map(({ name, annotations, description, inputSchema }) => ({ name, annotations, description, inputSchema })) } });
  if (message.method === 'tools/call') {
    const tool = findTool(message.params?.name);
    if (!tool) return reply({ error: { code: -32602, message: 'Ferramenta desconhecida.' } });
    const trace = traceCall(message.params, tool, call, connection.client);
    try { return reply({ result: (await callTool(tool, message.params.arguments ?? {}, trace.call, version, connection)).result }); }
    catch (error) { return reply({ result: FORM_CODES.has(/** @type {any} */ (error)?.code) ? text(await formQuestion(tool, error, call, message.params.arguments)) : toolFailure(error) }); }
    finally { trace.tell(); }
  }
  return reply({ error: { code: -32601, message: 'Método não suportado.' } });
}
