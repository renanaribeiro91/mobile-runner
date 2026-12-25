// @ts-check
import { callTool, toolFailure } from './call-tool.mjs';
import { FORM_CODES, formQuestion } from '../request/form-question.mjs';
import { text } from './tool-kit.mjs';
import { findTool, tools } from '../tools/catalog.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const INSTRUCTIONS = `Mobile Runner roda, controla e observa os apps cadastrados da pessoa em navegador, Android e iPhone, com logs, rede e evidências. Qualquer pedido pode ir em say, nas palavras da pessoa: runner_ask aceita tudo ("roda a loja no android", "mostra os erros de rede", "toca em Entrar", "libera espaço") e cada ferramenta também lê say. Se faltar algo ou houver dúvida, a resposta é uma pergunta com as opções numeradas e o valor a reenviar: pergunte à pessoa com a sua ferramenta de pergunta e chame de novo com a resposta.

Para usar o app: session_run, device_observe, device_flow (vários passos), device_act e device_wait (use e não guarde as credenciais que a pessoa passou), session_capture para provar, session_logs e session_request para erros e rede. Não edite arquivos dos projetos nem troque endereços. O que apaga dados ou muda a máquina só acontece depois do sim da pessoa na janela do Runner.`;
/**
 * One JSON-RPC message in, the reply out (null for notifications). `connection` is what lasts across one client's calls: the question a router left open and how to ask the person.
 * @param {any} message @param {import('../tools/tool.d.mts').Call} call @param {string} version @param {import('../tools/tool.d.mts').Connection} [connection]
 */
export async function handleMessage(message, call, version, connection = {}) {
  const id = message?.id;
  const reply = (/** @type {object} */ body) => ({ jsonrpc: '2.0', id, ...body });
  if (id === undefined || id === null) return null;
  if (message.method === 'initialize') {
    // The Claude profile this connection runs in, so the Runner keeps its Copiloto and its MCP link current there too; the Runner may be closed, which is fine.
    void call('agents.profile', { configDir: process.env.CLAUDE_CONFIG_DIR ?? '' }).catch(() => {});
    return reply({ result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'mobile-runner', version }, instructions: INSTRUCTIONS } });
  }
  if (message.method === 'ping') return reply({ result: {} });
  if (message.method === 'tools/list') return reply({ result: { tools: tools.map(({ name, annotations, description, inputSchema }) => ({ name, annotations, description, inputSchema })) } });
  if (message.method === 'tools/call') {
    const tool = findTool(message.params?.name);
    if (!tool) return reply({ error: { code: -32602, message: 'Ferramenta desconhecida.' } });
    try { return reply({ result: (await callTool(tool, message.params.arguments ?? {}, call, version, connection)).result }); }
    catch (error) { return reply({ result: FORM_CODES.has(/** @type {any} */ (error)?.code) ? text(await formQuestion(tool, error, call, message.params.arguments)) : toolFailure(error) }); }
  }
  return reply({ error: { code: -32601, message: 'Método não suportado.' } });
}
