// @ts-check
import { DEVICE_OPS, paramsSchema } from '../../../../contexts/devices/domain/control/environment/device-ops.mjs';
import { ENVIRONMENT_KINDS } from '../../../../contexts/devices/domain/control/environment/device-ops.constants.mjs';
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { interpretEnvironment } from '../../../../shared/domain/values/text/environment-phrases.mjs';
import { optionsText } from '../../../../shared/domain/values/text/phrases.mjs';
import { optionList } from '../../../../shared/domain/values/choice/resolution.mjs';
import { agentMessages } from '../../server/connection/agent-messages.constants.mjs';
import { capabilitiesText, operationText } from '../../presentation/device-text.mjs';
import { actText, flowText, waitText } from '../../presentation/screen-text.mjs';
import { actionFields, elementRef, waitFields } from '../../presentation/screen-fields.mjs';
import { ToolError } from '../../server/calls/tool-error.mjs';
import { compact, hints, png, string, text } from '../../server/kit/tool-kit.mjs';

/** What is read and done on the screen and on the device. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const controlTools = [
  { name: 'device_capabilities', annotations: hints('O que o aparelho permite', false, false, true), description: 'O que o agente pode fazer na sessão (observar, tocar, digitar, rolar...), por operação, e o que é limitado ou indisponível, com o motivo. Web, Android, Simulador e iPhone têm controle; no iPhone o modo diz se é o agente (wda) ou o iPhone Mirroring (mirroring). O estado do controle é preparing, ready, failed (não ficou pronto em 60 s), blocked (permissão, confiança, cabo ou rede), notfound ou busy; com retry o controle recomeça e o aparelho é verificado de novo.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), retry: { type: 'boolean', description: 'true: recomeça o controle do aparelho (tentar de novo / verificar de novo).' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(capabilitiesText(await call('device.capabilities', { sessionId: args.session, window: true, ...(args.retry ? { retry: true } : {}) }))); } },
  { name: 'device_observe', annotations: hints('Ler a tela', true), description: 'Lê a tela da sessão como uma árvore de elementos, uma linha por elemento: [e12] button "Entrar" x,y largura×altura native|web. Use a referência (e12) em device_act. No Android, a página da WebView aparece dentro do elemento webview. Atravessa shadow DOM e iframes da mesma origem. A árvore vem enxuta (até 300 elementos, listas longas resumidas, posição só do que se toca); o cabeçalho diz o que ficou de fora, e com maxNodes os itens de lista vêm todos.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), scope: { enum: ['viewport', 'all'], description: 'viewport (padrão) só o que está visível; all inclui o que está fora da tela.' },
      root: elementRef, query: { type: 'object', properties: { text: string('Texto contido no nome ou valor.'), role: string('Papel exato, ex.: button, textbox, link.') }, additionalProperties: false, description: 'Devolve só os elementos que combinam, sem hierarquia.' },
      source: { type: 'array', items: { enum: ['native', 'web', 'ocr'] }, description: 'Origens a incluir (padrão: todas).' }, format: { enum: ['text', 'json'] },
      maxNodes: { type: 'integer', minimum: 1, maximum: 1000, description: 'Padrão 300.' }, screenshot: { type: 'boolean', description: 'Anexa a captura da tela.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const { session, ...options } = args;
      const seen = await call('device.observe', { sessionId: session, ...options });
      return { content: [{ type: 'text', text: args.format === 'json' ? JSON.stringify({ obs: seen.obs, screen: seen.screen, header: seen.header, omitted: seen.omitted, missing: seen.missing, nodes: seen.nodes }) : seen.text }, ...(seen.screenshot ? [png(seen.screenshot)] : [])] };
    } },
  { name: 'device_act', annotations: hints('Agir na tela', false, false, false), description: 'Age na tela da sessão, por elemento (ref de device_observe) ou por ponto (at). tap, long_press, type (texto no elemento em foco ou no ref), clear, scroll (direction é o que você quer VER: down mostra o que está abaixo), swipe (direction é o movimento do dedo, oposto ao scroll), drag (de ref/at até to), press (enter, delete, tab, escape, back, forward, reload; home e apps só no aparelho), navigate (url http ou https). scroll com until rola até o texto aparecer, o conteúdo acabar ou maxScrolls. A resposta diz o que entrou e saiu da tela, o título e o diálogo aberto; com expect, também se o esperado apareceu: não releia a tela sem precisar. Para vários passos seguidos, use device_flow.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), ...actionFields, confirm: string('Código de aprovação de uma ação que apaga dados.') }, required: ['session', 'action'], additionalProperties: false },
    async run(args, call) {
      const { session, ...rest } = args;
      const done = await call('device.act', { sessionId: session, ...compact(rest) });
      if (done.ask === 'AMBIGUOUS') return { ...text(`${rest.target ? `"${rest.target}"` : 'Esse elemento'} aparece em mais de um elemento. Qual deles?`), ask: { field: 'ref', options: done.options } };
      if (done.ask === 'NOT_FOUND' && rest.target) return text(`Não achei "${rest.target}" na tela. Leia a tela com device_observe e veja o nome do elemento.`);
      if (done.ask === 'NOT_FOUND') return { ...text(`Esse elemento não está mais na tela. ${done.options.length ? 'Escolha um dos que estão na tela e chame' : 'Não há nada acionável agora. Leia a tela com device_observe e chame'} de novo com ref e obs ${done.obs}.`), ...(done.options.length ? { ask: { field: 'ref', options: done.options } } : {}) };
      return text(actText(done));
    } },
  { name: 'device_flow', annotations: hints('Fazer vários passos', false, false, false), description: 'Faz vários passos na tela numa chamada só, em ordem: cada passo é uma ação de device_act (com target ou ref) ou uma espera (wait, como o for de device_wait). Para no primeiro que não der certo e diz qual, por quê, o tempo de cada passo e como a tela ficou. Use sempre que já souber o caminho (login, menu, formulário): é mais rápido e gasta menos do que um passo por chamada. Ponha expect no passo que troca de tela; em any, o primeiro é o resultado esperado e os outros param o lote. A resposta já traz os erros e as chamadas que falharam durante os passos. Para validar, dê a cada lote o nome do que ele confere em check: resultado, tempo e print entram sozinhos no relatório de session_evidence. Com saveAs, o caminho que deu certo fica salvo no projeto; com goTo, no lugar de steps, o Runner refaz um caminho salvo a partir da tela de agora: tente goTo antes de procurar um lugar. Não apaga dados nem muda o aparelho: isso é device_app e device_environment, com o sim da pessoa.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), goTo: string('Nome de um caminho salvo (project_screens lista), no lugar de steps.'), check: string('O que este lote confere, como a pessoa diria, ex.: "Pedir reembolso". O mesmo nome outra vez substitui o resultado anterior.'), saveAs: string('Nome do lugar aonde estes passos levam, ex.: "Meus favoritos". Guarda os nomes dos botões, nunca um texto digitado.'), steps: { type: 'array', minItems: 1, maxItems: 20, description: 'Passos em ordem, ex.: [{"action":"type","target":"E-mail","text":"ana@exemplo.com"},{"action":"tap","target":"Entrar","expect":"Início"}].',
      items: { type: 'object', properties: { ...actionFields, wait: waitFields }, oneOf: [{ required: ['action'] }, { required: ['wait'] }], additionalProperties: false } } }, required: ['session'], anyOf: [{ required: ['steps'] }, { required: ['goTo'] }], additionalProperties: false },
    async run(args, call) {
      const done = await call('device.flow', { sessionId: args.session, ...(args.goTo ? { goTo: args.goTo } : { steps: args.steps.map(compact), ...(args.saveAs ? { saveAs: args.saveAs } : {}) }), ...(args.check ? { check: args.check } : {}) });
      return text(flowText(done, code => agentMessages[/** @type {keyof typeof agentMessages} */ (code)] ?? /** @type {Record<string, string>} */ (errorMessages)[code]));
    } },
  { name: 'device_wait', annotations: hints('Esperar a tela', true), description: 'Espera a tela ficar como você precisa: um texto, papel ou nome aparecer (ou sumir com gone), um ref voltar a existir, a página chegar a uma url, ou a tela ficar parada (idle: duas leituras iguais e a página carregada). Com any, várias alternativas ao mesmo tempo. Se um diálogo pede resposta e a tela para nele, responde logo com DIALOG_OPEN; sem o resultado no tempo, TIMEOUT: os dois com o título, o diálogo aberto, o nome mais parecido e a última leitura.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), for: waitFields,
      timeoutMs: { type: 'integer', minimum: 1, maximum: 60000, description: 'Padrão 10000; enquanto o app mostra que está processando, até 60000.' }, intervalMs: { type: 'integer', minimum: 100, maximum: 5000, description: 'Padrão 500.' } }, required: ['session', 'for'], additionalProperties: false },
    async run(args, call) {
      const { session, ...rest } = args;
      const done = await call('device.wait', { sessionId: session, ...compact(rest) });
      if (done.ask === 'AMBIGUOUS') return { ...text(`Esse elemento aparece em mais de um elemento. Qual deles?`), ask: { field: 'ref', options: done.options } };
      if (done.ask) return text(`Esse elemento não está mais na tela. Agora há: ${done.options.length ? optionList(done.options) : 'nada acionável'}.`);
      return text(waitText(done));
    } },
  { name: 'device_app', annotations: hints('Ciclo de vida do app', false, true, false), description: 'Ciclo de vida do app na sessão: launch, terminate, relaunch (fecha e abre de novo: recria a tela do app quando a página parou), install (.apk no Android, .app no Simulador do iOS, .ipa ou .app no iPhone), uninstall, clear_data, state, list, open_url. Sem app, vale o app da sessão. uninstall e clear_data apagam dados: a primeira chamada devolve CONFIRMATION_REQUIRED; peça a aprovação da pessoa no Runner e repita com o código em confirm. Veja device_capabilities para o que existe em cada aparelho.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), op: { enum: Object.keys(DEVICE_OPS.app) }, app: DEVICE_OPS.app.launch.props.app, path: DEVICE_OPS.app.install.props.path, url: DEVICE_OPS.app.open_url.props.url,
      confirm: string('Código de aprovação de uma ação que apaga dados.') }, required: ['session', 'op'], additionalProperties: false },
    async run(args, call) {
      const { session, op, confirm, ...params } = args;
      return text(operationText(await call('device.operate', { sessionId: session, kind: 'app', op, params: compact(params), ...(confirm ? { confirm } : {}) })));
    } },
  { name: 'device_environment', annotations: hints('Mudar estado do aparelho', false, true, false), description: 'Muda o estado do aparelho ou do navegador. Em palavras da pessoa, use say ("deixa sem internet", "fonte grande", "abre o link https://…", "limpa os dados do app"): se o pedido for ambíguo, a resposta lista o que dá para pedir. Ou, com precisão, kind e op: location (set, clear), permissions (grant, revoke, reset), network (offline, wifi, data, throttle, reset), environment (font_scale, display, display_reset, viewport, viewport_reset: só na web; viewport troca o tamanho, a densidade, o toque e o user agent da página por um aparelho do catálogo, ex.: preset iphone-17, sem recarregar), system (notification, biometric, add_file, remove_files). add_file entrega um arquivo deste computador (path) ao fluxo que pede anexo: chame na tela que o pede, sem tocar no botão de anexar; o arquivo entra direto no campo. Sem campo na tela, no emulador, no celular Android e no Simulador ele vai para a galeria ou para os arquivos, e aí você toca no botão e o escolhe pelo nome da resposta. remove_files tira essas cópias no fim. Cada kind+op tem os próprios params. Nem tudo existe em todo aparelho (emulador, aparelho real, web): device_capabilities lista o que vale e o motivo do que não. permissions.reset apaga permissões e pede confirm.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), kind: { enum: ENVIRONMENT_KINDS }, op: { type: 'string' }, params: { type: 'object' }, say: string('O pedido nas palavras da pessoa, em português ou inglês (em vez de kind e op).'), confirm: string('Código de aprovação de uma ação que apaga dados.') },
      required: ['session'], additionalProperties: false,
      oneOf: [{ required: ['say'] }, ...ENVIRONMENT_KINDS.flatMap(kind => Object.keys(/** @type {any} */ (DEVICE_OPS)[kind]).map(op => ({ required: ['kind', 'op'], properties: { kind: { const: kind }, op: { const: op }, params: paramsSchema(kind, op) } })))] },
    async run(args, call) {
      const { session, kind, op, params, confirm, say } = args;
      if (say !== undefined && kind === undefined) {
        const heard = interpretEnvironment(say);
        if ('options' in heard) return text(optionsText(heard.said, heard.options));
        if (heard.steps.length === 1) return text(operationText(await call('device.operate', { sessionId: session, kind: heard.steps[0].kind, op: heard.steps[0].op, params: heard.steps[0].params ?? {}, ...(confirm ? { confirm } : {}) })));
        // Several things at once: each runs, and the answer says which were applied and which failed and why.
        const applied = [], failed = [];
        for (const step of heard.steps) {
          try { applied.push(operationText(await call('device.operate', { sessionId: session, kind: step.kind, op: step.op, params: step.params ?? {}, ...(confirm ? { confirm } : {}) }))); }
          catch (error) { failed.push(`${step.kind}.${step.op}: ${/** @type {any} */ (error)?.code ?? /** @type {any} */ (error)?.message ?? 'falhou'}`); }
        }
        return text([...(applied.length ? [`Aplicado:\n${applied.join('\n')}`] : []), ...(failed.length ? [`Falhou:\n${failed.join('\n')}`] : [])].join('\n'));
      }
      if (kind === undefined || op === undefined) throw new ToolError('ARGUMENT_INVALID');
      return text(operationText(await call('device.operate', { sessionId: session, kind, op, params: params ?? {}, ...(confirm ? { confirm } : {}) })));
    } },
];
