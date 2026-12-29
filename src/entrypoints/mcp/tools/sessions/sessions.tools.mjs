// @ts-check
import { bestMatch, optionList, resolveTerm } from '../../../../shared/domain/values/choice/resolution.mjs';
import { hasEnded, isRunning, isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { filterPayload, logFilters } from '../../presentation/log-text.mjs';
import { buildIntent, intent } from '../../request/run/run-intent.mjs';
import { linkSource } from '../../run/choices/link-source.mjs';
import { runSession } from '../../run/start/run-session.mjs';
import { codeLines, sessionView, summaryText } from '../../presentation/session-view.mjs';
import { LIVE_THEN_ENDED } from '../../presentation/session-view.constants.mjs';
import { isEnded, isLive } from '../../request/run/sessions.mjs';
import { ToolError } from '../../server/calls/tool-error.mjs';
import { compact, hints, string, text } from '../../server/kit/tool-kit.mjs';
import { CONFIRM } from '../../server/kit/tool-kit.constants.mjs';

/** Where the project, the tools and the device differ in version, and what the Runner does about it: it does not stop the session. @param {any} report */
const noticesOf = report => { const notices = report.items.flatMap((/** @type {any} */ item) => item.notices ?? []); return notices.length ? notices : undefined; };

/** The sessions: run, followed, linked and stopped. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const sessionsTools = [
  { name: 'session_run', annotations: hints('Rodar app', false), description: 'Roda um app cadastrado do começo ao fim com as palavras da pessoa (say, ou os campos): acha o projeto e os ligados pelo nome, escolhe ambiente e aparelho, instala o que falta, planeja, inicia e espera o app ficar pronto. Diz o que escolheu e por quê. Para e diz o que fazer quando algo é da pessoa (valores, aprovação na janela do Runner, aparelho a conectar ou desbloquear) ou quando há mais de uma opção. Sem ref, roda a pasta do projeto com Live Reload. Se ainda estiver subindo, chame de novo com session para continuar esperando.',
    inputSchema: { type: 'object', properties: { say: string('O pedido nas palavras da pessoa, como ela disse: "loja com pagamentos ligado, live reload", "abre no iphone físico", "sobe a loja com pagamentos ligado na branch feature/x". O que faltar volta como pergunta com as opções; os campos abaixo valem por cima.'), project: string('Id, nome ou pasta do projeto, inteiro ou em parte (sem diferenciar maiúsculas, acentos e separadores). Sem ele, vem do say.'), platform: { enum: ['web', 'android', 'ios'], description: 'Sem ele, vem do say.' },
      environment: string('Id ou nome do ambiente. Sem ele, o único ou o de desenvolvimento.'), ref: string('Branch, tag ou SHA. Sem ele, a pasta do projeto (Live Reload).'),
      device: string('Id do aparelho, parte do nome, ou "físico", "emulador", "simulador". Sem ele, o Runner escolhe.'),
      linkTo: { type: 'array', maxItems: 16, items: { type: 'object', required: ['project'], properties: { project: string('Id ou parte do nome do projeto ligado.'), ref: string('Branch ou tag do projeto ligado. Sem ele, a pasta dele.') }, additionalProperties: false }, description: 'Projetos ligados que esta sessão usa.' },
      variant: string('Id ou nome da variante, quando o projeto declara mais de uma (ex.: o app de qual marca).'), session: string('Id de uma sessão que esta ferramenta iniciou, para continuar esperando.'),
      waitSeconds: { type: 'integer', minimum: 0, maximum: 240, description: 'Quanto esperar o app ficar pronto (padrão 120, máximo 240; 0 não espera).' } }, additionalProperties: false },
    async run(args, call) {
      let ask;
      const answer = await runSession(args, call, { buildIntent, onAsk: found => { ask = found; } });
      return { ...text(answer), ...(ask ? { ask } : {}) };
    } },
  { name: 'session_plan', annotations: hints('Planejar sessão', true), description: 'Verifica o que falta para rodar o projeto e devolve o planDigest exigido por session_start. Mostra só as pendências, cada uma com a ação possível (notices são avisos de versão: conte à pessoa, não impedem a sessão): action.kind install-tool pede prerequisite_install (installId e version); stop-session pede session_stop da outra sessão. pipeline traz os passos e o comando de início que a sessão executa. Depois de resolver, chame de novo.',
    inputSchema: { type: 'object', properties: intent, required: ['project', 'environment', 'platform'], additionalProperties: false },
    async run(args, call) {
      const report = await call('session.plan', buildIntent(args));
      return text(compact({ status: report.status, planDigest: report.planDigest,
        pending: report.items.filter((/** @type {any} */ item) => item.status !== 'ok').map((/** @type {any} */ item) => compact({ id: item.id, status: item.status, code: item.code, message: item.message, what: item.what, action: item.action })),
        notices: noticesOf(report),
        pipeline: report.pipeline ?? undefined }));
    } },
  { name: 'session_start', annotations: hints('Iniciar sessão', false, false, false), description: 'Inicia a sessão que session_plan liberou: leve project, environment e platform iguais aos do plano e o planDigest que ele devolveu. Para rodar de uma vez, do pedido da pessoa até o app pronto, prefira session_run.',
    inputSchema: { type: 'object', properties: { ...intent, planDigest: string('planDigest devolvido por session_plan.') }, required: ['project', 'environment', 'platform', 'planDigest'], additionalProperties: false },
    async run(args, call) { return text(await call('session.start', { intent: buildIntent(args), planDigest: args.planDigest })); } },
  { name: 'sessions_list', annotations: hints('Sessões', true), description: 'Lista as sessões em execução (all: true traz também as que terminaram) com estado e dados de conexão (url, remoteUrl, device, deviceId, platform) e a pasta do projeto (folder) para usar Playwright ou Appium. links diz, por projeto ligado, se o app usa o código local ou o publicado, com branch e commit.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean', description: 'Inclui as sessões que terminaram.' } }, additionalProperties: false },
    async run(args, call) {
      const sessions = /** @type {any[]} */ (await call('session.list', {}));
      const shown = args.all ? sessions : sessions.filter(isLive);
      const ended = sessions.length - shown.length;
      const listed = text(shown.map(session => sessionView(session, sessions)));
      return ended ? { ...listed, content: [...listed.content, { type: 'text', text: `${ended} ${ended === 1 ? 'sessão terminou' : 'sessões terminaram'} e não ${ended === 1 ? 'está' : 'estão'} na lista: chame com all: true para ver.` }] } : listed;
    } },
  { name: 'session_stop', annotations: hints('Parar sessão', false, true, true), description: 'Para a sessão em execução e limpa o workspace dela; os logs, as capturas e as gravações ficam. O emulador ou simulador que o Runner ligou para ela é desligado quando nenhuma outra sessão o usa; um aparelho que já estava ligado e um aparelho físico ficam como estavam. Use quando a pessoa pedir para parar ou quando for rodar outra versão no lugar.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), users: { enum: ['publish', 'stop'], description: 'Quando outros apps usam esta sessão: "publish" (padrão) passa cada um ao endereço publicado do projeto e segue; "stop" para esses apps também. A resposta diz quem usava.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const sessions = await call('session.list', {}).catch(() => []);
      const all = Array.isArray(sessions) ? sessions : [];
      const live = all.find((/** @type {any} */ item) => item.id === args.session);
      const users = (live?.usedBy ?? []).map((/** @type {any} */ user) => all.find((/** @type {any} */ item) => item.id === user.id)).filter((/** @type {any} */ item) => item && isLive(item));
      for (const host of users) {
        if (args.users === 'stop') await call('session.stop', { sessionId: host.id });
        else if (isRunning(host)) {
          const link = host.links?.find((/** @type {any} */ item) => item.sessionId === args.session);
          if (link) await call('session.relink', { sessionId: host.id, repositoryId: link.repositoryId, source: 'published', reason: 'stopped-by-you' });
        }
      }
      const stopped = await call('session.stop', { sessionId: args.session });
      if (!users.length) return text(stopped);
      const named = users.map((/** @type {any} */ host) => `${host.id} (${host.platform})`).join(', ');
      return text({ ...stopped, usedBy: users.map((/** @type {any} */ host) => host.id), note: args.users === 'stop' ? `Usada por ${named}: eles foram parados também.` : `Usada por ${named}: eles seguem rodando com o endereço publicado.` });
    } },
  { name: 'session_link', sessionPools: [(/** @type {any} */ session) => isLive(session) && session.links?.length > 0], annotations: hints('Trocar ligação', false, false, true), description: 'Troca, numa sessão que já roda, a ligação com um projeto entre o código dele ("local") e o endereço publicado ("published"), na mesma sessão: só o servidor do app reinicia (cerca de 1 min), com o mesmo código, dependências e logs; o app no aparelho não é reinstalado, só reabre. A sessão do projeto ligado continua rodando; pare-a com session_stop se não for mais usar. Entenda pedidos como "usa o publicado do pagamentos" ou "volta para o meu código do carrinho": project é o nome ou parte dele.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão do app que usa o projeto ligado.'), project: string('Id, nome ou pasta do projeto ligado, inteiro ou em parte (sem diferenciar maiúsculas, acentos e separadores).'),
      source: { enum: ['local', 'published'], description: '"local": o app usa o código do projeto ligado (inicia ou reaproveita a sessão dele). "published": o app usa o endereço publicado.' } }, required: ['session', 'project', 'source'], additionalProperties: false },
    async run(args, call) { return text(await linkSource(args, call)); } },
  { name: 'session_verify', sessionPools: [isUncertain], annotations: hints('Conferir processos', false, false, true), description: 'Confere agora se os processos de uma sessão que não confirmou a parada já terminaram (estado STOP_FAILED ou falha com motivo de processo incerto). Se terminaram, a sessão passa a parada e pode ser excluída; senão devolve uncertain true e nada é encerrado. Para encerrar de novo, use session_stop.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('session.verify', { sessionId: args.session })); } },
  { name: 'session_rerun', sessionPools: [isEnded], annotations: hints('Rodar de novo', false, false, false), description: 'Roda de novo uma sessão que terminou, com as mesmas escolhas e uma verificação nova. Devolve a nova sessão ou, se algo bloqueia, o que bloqueia. Se já houver uma sessão igual em andamento (mesmo código, ambiente, plataforma e aparelho), devolve ela com existing: true e uma nota, em vez de abrir outra.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão que terminou.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const result = await call('session.rerun', { sessionId: args.session });
      return text(result?.started?.existing ? { ...result, note: 'Já havia uma sessão igual em andamento: devolvi ela em vez de abrir outra.' } : result);
    } },
  { name: 'session_artifact', sessionPools: LIVE_THEN_ENDED, annotations: hints('App compilado', true), description: 'O app que a sessão compilou e instalou: caminho do arquivo (.apk, .app), tipo, id do app, tamanho e sha256. Use o caminho em device_app install para pôr a mesma versão em outro aparelho.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const [sessions, { file }] = await Promise.all([call('session.list', {}), call('artifact.reveal', { sessionId: args.session })]);
      return text({ file, ...sessions.find((/** @type {any} */ item) => item.id === args.session)?.artifact });
    } },
  { name: 'session_summary', sessionPools: LIVE_THEN_ENDED, annotations: hints('Resumo da sessão', true), description: 'Resumo para decidir o próximo passo: estado e etapa da sessão, se o app está pronto (endereço), contagem de eventos por origem e nível, quantas vezes o app carregou uma página (recarga incluída) e a última, últimos erros do console e requisições com erro (com id para session_request). Aceita os mesmos filtros de session_logs; com since e until, compara dois momentos (resumo antes e depois de uma mudança). Termina com o último id, a marca para since.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), ...logFilters }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const [sessions, summary] = await Promise.all([call('session.list', {}), call('logs.summary', { sessionId: args.session, ...filterPayload(args) })]);
      const session = sessions.find((/** @type {any} */ item) => item.id === args.session);
      if (!session) throw new ToolError('SESSION_NOT_FOUND');
      return text(summaryText(session, summary, await codeLines(session, sessions, call)));
    } },
  { name: 'session_remove', annotations: hints('Excluir sessões paradas', false, true, true), description: 'Exclui da lista sessões que já pararam (STOPPED, FAILED ou NOT_RUN), com logs, capturas e gravações. Nunca exclui sessão em execução: pare antes com session_stop. Diga quais em sessions (id ou nome) ou stopped true para todas as paradas; sem nada, exclui a única parada ou pergunta qual. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { sessions: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Ids ou nomes das sessões paradas a excluir.' }, stopped: { type: 'boolean', description: 'true: todas as sessões paradas.' }, confirm: string(CONFIRM) }, additionalProperties: false },
    async run(args, call) {
      const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]);
      const names = new Map(catalog.map((/** @type {any} */ project) => [project.id, project.manifest?.displayName ?? project.id]));
      const pool = sessions.filter(hasEnded).map((/** @type {any} */ session) => ({ id: session.id, name: [names.get(session.repositoryId) ?? session.repositoryId, session.platform, session.variant, session.state].filter(Boolean).join(' '), folder: session.repositoryId }));
      /** @type {{ id: string, name: string }[]} */
      let chosen = [];
      if (args.stopped) chosen = pool;
      else if (args.sessions?.length) {
        for (const term of args.sessions) {
          const found = resolveTerm(term, pool);
          const item = 'item' in found ? found.item : 'none' in found ? bestMatch(term, pool) : null;
          if (item) chosen.push(/** @type {any} */ (item));
          else if ('many' in found) return { ...text(`"${term}" combina com mais de uma sessão parada. Qual delas?`), ask: { field: 'sessions', options: found.many } };
          else return text(`Não achei a sessão parada "${term}". ${pool.length ? `Paradas: ${optionList(pool)}.` : 'Nenhuma sessão parada; a que roda precisa de session_stop antes.'}`);
        }
      } else if (pool.length === 1) chosen = pool;
      else if (pool.length) return { ...text(`Qual sessão parada excluir?`), ask: { field: 'sessions', options: pool } };
      if (!chosen.length) return text('Não há sessão parada para excluir.');
      const done = await call('session.remove', { sessionIds: chosen.map(item => item.id), ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(`Excluí ${done.removed.length} ${done.removed.length === 1 ? 'sessão' : 'sessões'}.${done.kept?.length ? ` ${done.kept.length} ficou: ainda em uso ou sem confirmar que parou.` : ''}`);
    } },
  { name: 'session_share', annotations: hints('Compartilhar sessão na rede', false, false, true), description: 'Abre uma sessão web para outros aparelhos da mesma rede, por um link que expira, ou fecha o compartilhamento (enabled false). Abrir pede o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), enabled: { type: 'boolean', description: 'true abre (padrão), false fecha.' }, confirm: string(CONFIRM) }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const enabled = args.enabled !== false;
      const done = await call('session.share', { sessionId: args.session, enabled, ...(enabled && args.confirm ? { confirm: args.confirm } : {}) });
      return text(enabled ? `Compartilhada em ${done.url}${done.expiresAt ? ` até ${new Date(done.expiresAt).toLocaleTimeString('pt-BR')}` : ''}.` : 'Compartilhamento encerrado.');
    } },
];
