// @ts-check
import { LIVE_THEN_ENDED } from '../../presentation/session-view.constants.mjs';
import { compact, hints, string, text } from '../../server/kit/tool-kit.mjs';

/** Prints, videos and the evidence folder. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const evidenceTools = [
  { name: 'session_screenshot', sessionPools: LIVE_THEN_ENDED, annotations: hints('Última captura', true), description: 'A última captura de tela que a sessão guardou (PNG); sem nenhuma guardada, mostra a tela agora, sem salvar arquivo nem ligar o controle. Para guardar um print agora, use session_capture.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const { dataUrl } = await call('artifact.screenshot', { sessionId: args.session });
      return { content: [{ type: 'image', data: String(dataUrl).replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }] };
    } },
  { name: 'session_capture', annotations: hints('Capturar a tela', false, false, false), description: 'Tira um print da tela do aparelho agora, salva na pasta de dados do Runner e devolve a imagem e o caminho.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const { file, dataUrl } = await call('session.capture', { sessionId: args.session });
      return { content: [{ type: 'image', data: String(dataUrl).replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }, { type: 'text', text: file }] };
    } },
  { name: 'session_record_start', annotations: hints('Começar gravação', false, false, false), description: 'Começa a gravar o vídeo da tela (navegador, Android e Simulator; o iPhone físico grava pela janela do Runner). Uma gravação por sessão. Junto do vídeo sai o passo a passo em .md: cada toque com o minuto, as chamadas com a resposta, os eventos de analytics com o objeto e o que mudou na tela.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), steps: { type: 'boolean', description: 'false grava só o vídeo, sem o passo a passo.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { await call('session.record', { sessionId: args.session, action: 'start', steps: args.steps !== false }); return text('Gravando.'); } },
  { name: 'session_record_stop', annotations: hints('Parar gravação', false, false, false), description: 'Para a gravação de vídeo da sessão e devolve o caminho do vídeo (file) e do passo a passo (steps), para anexar os dois ao ticket. Use depois de session_record_start.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('session.record', { sessionId: args.session, action: 'stop' })); } },
  { name: 'session_evidence', sessionPools: LIVE_THEN_ENDED, annotations: hints('Montar evidências', false, false, false), description: 'Monta o relatório e a pasta de evidências da sessão: abre com o resultado (aprovado, reprovado ou incompleto) e a tabela dos passos conferidos com check em device_flow. Devolve result, dir, ticket (texto pronto para colar), attach (o que anexar) e internal (o que não sai do time: logs.md e requisicoes/ têm o tráfego completo do app, com tokens e dados pessoais).',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), title: string('Título do resumo.'), notes: string('Notas livres, por exemplo os passos para reproduzir.'), notVerified: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 60 }, description: 'O que o pedido incluía e não foi conferido: o resultado fica incompleto.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { const { files: _all, ...made } = await call('session.evidence', { sessionId: args.session, ...compact({ title: args.title || undefined, notes: args.notes || undefined, notVerified: args.notVerified }) }); return text(made); } },
];
