// @ts-check
import { interpretLogs } from '../../../../shared/domain/values/text/log-phrases.mjs';
import { optionsText } from '../../../../shared/domain/values/text/phrases.mjs';
import { briefLogsText, filterPayload, logFilters, logsText, requestText } from '../../presentation/log-text.mjs';
import { PRECISE } from '../../presentation/log-text.constants.mjs';
import { LIVE_THEN_ENDED } from '../../presentation/session-view.constants.mjs';
import { ToolError } from '../../server/calls/tool-error.mjs';
import { compact, hints, string, text } from '../../server/kit/tool-kit.mjs';

/** What a session wrote: its log and its requests. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const logsTools = [
  { name: 'session_logs', sessionPools: LIVE_THEN_ENDED, annotations: hints('Logs da sessão', true), description: 'Eventos de log da sessão, um por linha: "id hora origem nível mensagem". Requisições aparecem como "GET 200 /caminho?query · 120 ms · servidor · tamanho"; use session_request com o id para ver cabeçalhos e corpos. Passe since com o último id para ler só o que veio depois; since e until delimitam um período. Erros trazem a pilha com o arquivo:linha do código do app quando o servidor dele serve o source map. Com detail, os objetos do console vêm inteiros sob a linha. Veja se o app recarregou com search "carregou" na origem runner.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), say: string('O pedido nas palavras da pessoa: "o que deu erro", "as chamadas que falharam", "os avisos", "o log nativo"; os filtros abaixo, se vierem, valem por cima.'), ...logFilters,
      detail: { type: 'boolean', description: 'Inclui, sob cada linha do console, os objetos completos que o app registrou e a pilha inteira (erros já trazem a pilha; as outras linhas trazem só a origem).' },
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Quantidade de eventos (padrão 50). Com since, os mais antigos depois dele; sem, os mais recentes.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const heard = args.say === undefined ? { filters: {} } : interpretLogs(args.say);
      if ('options' in heard) return text(optionsText(args.say, heard.options));
      const events = await call('logs.query', { sessionId: args.session, ...filterPayload({ ...heard.filters, ...compact(args) }), limit: Math.min(args.limit ?? 50, 200) });
      const options = { full: args.detail === true, forward: args.since !== undefined };
      const asked = { ...heard.filters, ...compact(args) };
      return text(Object.keys(asked).some(key => PRECISE.has(key)) || args.limit === 1 ? logsText(events, options) : briefLogsText(events, options));
    } },
  { name: 'session_request', sessionPools: LIVE_THEN_ENDED, annotations: hints('Requisição HTTP', true), description: 'Uma requisição HTTP da sessão (navegador, Android ou iPhone), completa: método, endereço com parâmetros, status, duração, cabeçalhos de envio e de resposta e os corpos inteiros. Corpo binário vem só com tipo, tamanho e caminho do arquivo. Traz também quem fez a chamada (a pilha do iniciador, no código do app quando há source map). O id vem de session_logs.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), id: string('Id do evento http em session_logs.') }, required: ['session', 'id'], additionalProperties: false },
    async run(args, call) {
      const detail = await call('session.request', { sessionId: args.session, id: args.id });
      if (!detail) throw new ToolError('REQUEST_NOT_FOUND');
      return text(requestText(detail));
    } },
];
