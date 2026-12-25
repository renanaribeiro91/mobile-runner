// @ts-check
import { CLEANUP_ITEMS, OLD_ITEM } from '../../../shared/domain/values/disk-groups.mjs';
import { interpretEnvironment, words } from '../../../shared/domain/values/phrases.mjs';
import { interpretRun } from '../../../shared/domain/sessions/run-words.mjs';

/**
 * The one home for what a person may say to the Runner: which tool a phrase asks for (`route`) and what the phrase gives that tool (`hear`).
 * Words only, no IO: the tools resolve names against the Runner's projects, sessions and devices, and ask when the words are not enough.
 */

/** @typedef {{ platform?: string, ref?: string, device?: string, environment?: string, port?: number, path?: string, url?: string, quoted?: string }} Slots */
/** @typedef {(said: string, text: string, slots: Slots) => Record<string, any>} Hears */
/** @typedef {{ tool: string, when: (RegExp | ((said: string, text: string) => boolean))[], weight: number, not?: RegExp, hears?: Hears }} Intent */

/** What the phrase says about where and how, whatever the tool. @param {string} text @returns {Slots} */
export function slotsOf(text) {
  const said = words(text);
  const heard = interpretRun(text);
  const port = Number(said.match(/\b(?:porta|port)\s+(\d{2,5})\b|:(\d{4,5})\b/)?.slice(1).find(Boolean));
  return { platform: heard.platform, ref: heard.ref, device: heard.device, environment: heard.environment, ...(port ? { port } : {}),
    path: text.match(/(?:^|\s)((?:~|\.{1,2})?\/[^\s"'`]+)/)?.[1], url: text.match(/https?:\/\/[^\s"'`]+/)?.[0], quoted: text.match(/["“«'‘]([^"”»'’]+)["”»'’]/)?.[1] };
}

const START = /\b(roda|rode|rodar|sobe|subir|inicia|iniciar|executa|executar|testa|testar|run|start|launch|open|abre|abrir)\b/;
/** "meu android não aparece", "não reconhece o celular", "como pareio o telefone": the list says what each phone lacks. */
const PHONE = '(?:celular|telefone|iphone|android)', LOST = '(?:nao|n) (?:ta |esta )?(?:aparece|aparecendo|acha|achando|encontra|encontrando|conecta|conectando|reconhece|reconhecendo)';
const PHONE_MISSING = new RegExp(`\\b${PHONE}\\b.*\\b${LOST}\\b|\\b${LOST}\\b.*\\b${PHONE}\\b|\\b(?:parear|pareia|pareio|pareamento|preparar|preparo)\\b.*\\b${PHONE}\\b`);
const VIRTUAL = /\b(emulador|simulador|aparelho virtual|emulator|simulator|avd)\b/;
const MAKE = /\b(apaga|apagar|exclui|excluir|remove|remover|delete|deleta|tira|tirar)\b/;
const SESSION_WORD = /\b(sessao|sessoes|session|sessions)\b/;
const CLEAN = /\b(limpa|limpar|libera|liberar|faxina|clean|free|prune)\b/;
const CLEANUP_WORDS = /** @type {Record<string, RegExp>} */ ({ dependencies: /dependenc|pacotes|npm|\bgit\b/, node: /\bnode\b/, android: /android|\bsdk\b|\bjava\b|\bjdk\b/, iphone: /iphone|\bios\b|cocoapods/, records: /registros|gravac|evidenc|\blogs?\b/, copies: /copias?|live ?reload/, old: /antig|velh|\bold\b|obsolet|compilad/ });

/** The cleanup items a phrase names, all of them only when it says so ("tudo"); with none named, the question lists them. @param {string} said */
const cleanupItems = said => [...CLEANUP_ITEMS, OLD_ITEM].filter(item => /\b(tudo|everything|todas as categorias)\b/.test(said) || CLEANUP_WORDS[item.id].test(said)).map(item => item.id);

/** What a phrase about switching a linked project says besides which project: the rest names it. */
const LINK_FILLER = new Set(['usa', 'usar', 'use', 'volta', 'voltar', 'troca', 'trocar', 'muda', 'mudar', 'switch', 'o', 'a', 'os', 'as', 'do', 'da', 'de', 'no', 'na', 'para', 'pra', 'meu', 'minha', 'codigo', 'local', 'publicado', 'publicada', 'published', 'pasta', 'endereco', 'projeto', 'sessao', 'e', 'ai']);

const CLAUSE = /\b(?:em|no|na|on|in)\s+(?:o |a |the )?(?:(?:campo|bot[aã]o|link|field|button)\s+)?([\p{L}\p{N}][\p{L}\p{N} ]{0,40})$/u;
const TYPE_VERB = /\b(?:digita|digite|escreve|escreva|type|input)\b\s*(.*)$/iu;
const ARTICLE = /^(?:o|a|os|as|um|uma|the)$/i;

/** What a typing phrase types and where: the quoted text, or the word that looks like a value (an address, a number, a path) when the phrase does not quote one, and the field it names; what is left of the value names the field. @param {string} text @param {string | undefined} quoted @param {string | undefined} named */
function typed(text, quoted, named) {
  if (quoted) return { text: quoted, ...(named ? { target: named } : {}) };
  const before = text.slice(0, text.match(CLAUSE)?.index ?? text.length);
  const rest = (before.match(TYPE_VERB)?.[1] ?? '').split(/\s+/).filter(word => word && !ARTICLE.test(word));
  const value = rest.find(word => /[@\d/]/.test(word));
  const field = rest.filter(word => word !== value).join(' ');
  if (value) return { text: value, ...((named ?? field) ? { target: named ?? field } : {}) };
  return { ...(rest.length ? { text: rest.join(' ') } : {}), ...(named ? { target: named } : {}) };
}

const act = (/** @type {string} */ said, /** @type {string} */ text, /** @type {Slots} */ slots) => {
  const named = text.match(CLAUSE)?.[1]?.trim();
  if (/\b(digita|digite|escreve|escreva|type|input)\b/.test(said)) return { action: 'type', ...typed(text, slots.quoted, named) };
  const target = slots.quoted ?? named;
  if (/\b(rola|role|rolar|scroll|desce|sobe a tela)\b/.test(said)) return { action: 'scroll', direction: /\b(cima|up|sobe)\b/.test(said) ? 'up' : 'down' };
  if (/\b(desliza|deslizar|swipe)\b/.test(said)) return { action: 'swipe', direction: /\b(esquerda|left)\b/.test(said) ? 'left' : /\b(direita|right)\b/.test(said) ? 'right' : /\b(baixo|down)\b/.test(said) ? 'down' : 'up' };
  if (/\b(segura|long ?press)\b/.test(said)) return { action: 'long_press', ...(target ? { target } : {}) };
  if (/\b(volta|back|voltar)\b/.test(said)) return { action: 'press', key: 'back' };
  if (/\b(navega|navigate)\b/.test(said) && slots.url) return { action: 'navigate', url: slots.url };
  return { action: 'tap', ...(target ? { target } : {}) };
};

/** "vai para Meus favoritos": a place of the app, reached by its saved path. */
const GO_TO = /^(?:(?:agora|por favor|please)\s+)?(?:vai|va|ir|navega|navegue|go)\s+(?:para|pra|ate|to)\b(?!.*https?:)/;
const PLACE = /\b(?:para|pra|at[eé]|to)\s+(?:(?:a|o|as|os|the)\s+)?(?:tela\s+(?:de\s+|do\s+|da\s+)?)?(.{2,60}?)[.!]?$/iu;

const WAITS = /\b(?:espera|esperar|aguarda|aguardar|wait)\b/;
const ACTS = /\b(?:toca|tocar|toque|clica|clicar|aperta|apertar|tap|click|press|digita|digite|digitar|escreve|escreva|type|rola|role|rolar|scroll|desliza|deslizar|swipe|segura|long ?press|navega|navigate|volta|voltar|back)\b/;
const STEP_BREAK = /\s*(?:[,;]\s*(?:e\s+|and\s+)?(?:depois\s+|then\s+)?|\s(?:e\s+|and\s+)?(?:depois|then)\s+|\s(?:e|and)\s+(?=(?:toca|toque|clica|aperta|digita|digite|escreve|escreva|rola|role|desliza|segura|volta|espera|aguarda|tap|click|press|type|scroll|swipe|wait)\b))/iu;

const waits = (/** @type {string} */ said, /** @type {Slots} */ slots) => slots.quoted ? { text: slots.quoted, ...(/\b(sumir|desaparecer|gone|disappear)\b/.test(said) ? { gone: true } : {}) } : /\b(parada|parar|idle|estavel|carregar|loading|settle)\b/.test(said) ? { idle: true } : {};

/** The steps of a phrase that asks for more than one thing on the screen, in order; undefined when any part of it is not one. What is quoted is never split. @param {string} text */
function stepsOf(text) {
  /** @type {string[]} */
  const kept = [];
  const parts = text.replace(/["“«][^"”»]*["”»]/g, quote => `\u0000${kept.push(quote) - 1}\u0000`).split(STEP_BREAK).filter(Boolean).map(part => part.replace(/\u0000(\d+)\u0000/g, (_all, at) => kept[Number(at)]));
  if (parts.length < 2 || !parts.every(part => ACTS.test(words(part)) || WAITS.test(words(part)))) return undefined;
  return parts.map(part => { const said = words(part), slots = slotsOf(part); return WAITS.test(said) ? { wait: waits(said, slots) } : act(said, part, slots); });
}

/** @type {Intent[]} */
export const INTENTS = [
  { tool: 'session_run', when: [START], weight: 1 },
  { tool: 'runner_status', when: [/\brunner\b/, /\b(status|aberto|ativo|funcionando|esta rodando|open|versao|version)\b/], weight: 3 },
  { tool: 'projects_list', when: [/\b(lista|listar|quais|mostra|mostrar|list|show|which|meus)\b/, /\b(projetos|projects|apps cadastrados)\b/], weight: 3 },
  { tool: 'project_options', when: [/\b(branches|branch|tags|ambientes|variantes|environments|plataformas)\b/, /\b(quais|lista|mostra|existem|disponiveis|tem|which|list|show|available)\b/], weight: 3 },
  { tool: 'prerequisites_check', when: [/\b(confere|conferir|verifica|verificar|checa|checar|check|falta)\b/, /\b(ferramentas|prerequisitos|requisitos|maquina|tools|prerequisites|instalar)\b/], weight: 3 },
  { tool: 'prerequisite_install', when: [/\b(instala|instalar|install|conserta|baixa)\b/, /\b(node|jdk|java|android sdk|android studio|\bsdk\b|cocoapods|git|android emulator|emulador android|linha de comando|cmdline)\b/], not: /\.(apk|ipa|app)\b/, weight: 4,
    hears: said => { if (/linha de comando|cmdline|command.?line/.test(said)) return { id: 'android-cmdline-tools' }; const id = ['android-emulator', 'android-studio', 'android-sdk', 'cocoapods', 'jdk', 'node', 'git'].find(name => said.includes(name.replace('-', ' ')) || said.includes(name)); return id ? { id } : /\bjava\b/.test(said) ? { id: 'jdk' } : /\bsdk\b/.test(said) ? { id: 'android-sdk' } : {}; } },
  { tool: 'devices_list', when: [/\b(aparelhos|dispositivos|devices|celulares|emuladores|simuladores)\b/, /\b(lista|quais|mostra|tem|conectados|disponiveis|list|show|which|connected)\b/], weight: 3 },
  { tool: 'device_view', when: [/\b(ve|ver|veja|mostra|mostrar|show|see)\b/, /\b(tela|screen)\b/, /\b(aparelho|emulador|simulador|celular|device)\b/], weight: 5 },
  { tool: 'phone_mirror', when: [new RegExp(`\\b(espelha|espelhe|espelhar|espelhamento|espelhados?|mirror|mirroring)\\b|${PHONE_MISSING.source}`)], weight: 8,
    hears: said => ({ action: PHONE_MISSING.test(said) || /\b(quais|lista|listar|list|which)\b/.test(said) ? 'list'
      : /\b(grava|grave|gravar|gravacao|record|recording)\b/.test(said) ? /\b(parar|pare|termina|terminar|termine|encerra|encerrar|encerre|finaliza|finalizar|stop)\b|\bpara (a |de |o )?(grava|record)|^para\b/.test(said) ? 'record_stop' : 'record_start'
      : /\b(captura|capturar|capture|print|foto)\b/.test(said) ? 'capture'
      : /\b(tira|tirar|tire|remove|remover|remova|fecha|fechar|feche|encerra|encerrar|encerre|parar|pare|stop|hide)\b|^para\b|\bpara de espelh/.test(said) ? 'hide' : 'show', ...(/\biphone\b/.test(said) ? { device: 'iphone' } : /\bandroid\b/.test(said) ? { device: 'android' } : {}) }) },
  { tool: 'devices_boot', when: [/\b(liga|ligar|boot|sobe|inicia|start)\b/, VIRTUAL], weight: 4 },
  { tool: 'devices_create', when: [/\b(cria|criar|create|novo|nova)\b/, VIRTUAL], weight: 4 },
  { tool: 'devices_delete', when: [MAKE, VIRTUAL], weight: 4 },
  { tool: 'device_open_outside', when: [START, /\b(emulador|simulador|aparelho)\b/, /\b(fora|janela propria|outside|separad\w*|outra janela)\b/], weight: 10 },
  { tool: 'device_close_outside', when: [/\b(fecha|fechar|close)\b/, /\b(emulador|simulador|aparelho)\b/, /\b(janela|fora|outside)\b/], weight: 10 },
  { tool: 'device_restart', when: [/\b(liga|ligar|sobe|reinicia|reiniciar|restart)\b/, /\b(emulador|simulador|aparelho)\b/, /\b(de novo|novamente|outra vez|again)\b/], weight: 10 },
  { tool: 'device_start_over', when: [/\b(do zero|from scratch|start over|comeca de novo|de novo)\b/, /\b(apaga|apagar|apague|reinstala|reinstalar|reinstale|desinstala|desinstalar|zera|zerar|wipe|erase|reinstall|uninstall)\b/, /\b(app|aplicativo)\b/], weight: 10 },
  { tool: 'session_plan', when: [/\b(planeja|planejar|plan|pendencias)\b/], weight: 3 },
  { tool: 'session_start', when: [/\b(plandigest|plan digest|digest)\b/], weight: 4 },
  { tool: 'sessions_list', when: [SESSION_WORD, /\b(lista|quais|mostra|tem|rodando|abertas|ativas|list|show|running|open)\b/], weight: 3, hears: said => /\b(terminadas?|terminaram|encerradas?|paradas?|antigas?|anteriores|todas|historico|ended|stopped|past|all)\b/.test(said) ? { all: true } : {} },
  { tool: 'sessions_list', when: [/\b(continua esperando|ja subiu|terminou de subir|(o )?app (esta|ta|ja esta) pronto|(a )?sessao caiu|status da sessao|estado da sessao|is it ready|session status)\b/], weight: 6, hears: said => /\bcaiu\b/.test(said) ? { all: true } : {} },
  { tool: 'app_install', when: [/\b(instala|instalar|install)\b/, /\b(apk|ipa|arquivo|branch|no aparelho|no celular|file)\b|\.(apk|ipa|app)\b/], weight: 4, hears: (_said, _text, slots) => ({ ...(slots.path ? { file: slots.path } : {}), ...(/\.apk$/i.test(slots.path ?? '') ? { platform: 'android' } : /\.(ipa|app)$/i.test(slots.path ?? '') ? { platform: 'ios' } : {}) }) },
  { tool: 'app_install_status', when: [/\b(instalacao|instalacoes|installs?|installation)\b/, /\b(andamento|status|como esta|progresso|cancela|cancelar|progress|cancel|apaga|remove|limpa)\b/], weight: 4,
    hears: said => ({ ...(/\b(cancela|cancelar|cancel)\b/.test(said) ? { cancel: true } : {}), ...(/\b(apaga|remove|limpa)\b/.test(said) ? { remove: true } : {}) }) },
  { tool: 'session_stop', when: [/^(?:(?:por favor|pf|pode|please)\s+)?(para|pare|parar|stop|encerra|encerrar|finaliza|finalizar|derruba|mata)\b/, /\b(sessao|sessoes|session|execucao|rodando|app|servidor|server|tudo)\b|§projeto/], not: /\b(gravacao|gravar|recording|compartilh|share)\b/, weight: 4 },
  { tool: 'session_link', when: [/\b(usa|usar|volta|troca|trocar|muda|mudar|use|switch)\b/, /\b(publicado|publicada|published|meu codigo|codigo local|minha pasta)\b/], weight: 4,
    hears: said => { const project = said.split(' ').filter(word => !LINK_FILLER.has(word)).join(' '); return { source: /\b(publicado|publicada|published)\b/.test(said) ? 'published' : 'local', ...(project ? { project } : {}) }; } },
  { tool: 'session_verify', when: [/\b(confere|verifica|confirma|check)\b/, /\b(processos|parada|parou|encerrou|stopped|processes)\b/], weight: 4 },
  { tool: 'session_rerun', when: [/\b(roda|rode|executa|run|repete|reroda|rerun|repeat)\b/, /\b(de novo|novamente|outra vez|again)\b|\brerun\b|\breroda\b/], weight: 10 },
  { tool: 'session_artifact', when: [/\b(app compilado|artefato|artifact|apk gerado|caminho do apk|arquivo do app|binario)\b|\b(pega|pegar|onde esta|cade|me da|get)\b.*\b(apk|ipa)\b/], weight: 4 },
  { tool: 'session_logs', when: [/\b(logs?|erros?|errors?|avisos|warnings?|console|chamadas|requisicoes|requests|falhou|falharam)\b/], not: /\b(limpa|limpar|apaga|apagar|clear)\b/, weight: 3 },
  { tool: 'session_logs', when: [/\b(quanto tempo|demorou|levou|how long)\b/], weight: 6, hears: () => ({ search: 'levou', channel: ['runner'] }) },
  { tool: 'session_summary', when: [/\b(resumo|summary|panorama|visao geral|como esta a sessao)\b/], weight: 4 },
  { tool: 'session_request', when: [/\b(requisicao|chamada|request)\b/, /\b(detalhe|detalhes|completa|corpo|cabecalho|body|headers|detail)\b|\b[0-9a-z]{9}-[0-9a-z]{1,4}\b/], weight: 4,
    hears: (_said, text) => { const id = text.match(/\b[0-9a-z]{9}-[0-9a-z]{1,4}\b/i)?.[0]; return id ? { id } : {}; } },
  { tool: 'inspector_dom', when: [/\b(seletor|selector|css|elemento|elementos|dom|estilo|computed)\b/, /\b(le|ler|mostra|qual|valor|read|show|what)\b/], weight: 3,
    hears: (_said, text, slots) => { const selector = slots.quoted ?? text.match(/(?:^|\s)([#.][\w-]+(?:[#.][\w-]+)*|[a-z][\w-]*(?:[#.][\w-]+)+)(?=\s|$)/i)?.[1]; return selector ? { selector } : {}; } },
  { tool: 'inspector_storage', when: [/\b(localstorage|local storage|sessionstorage|session storage|cookies?|indexeddb|banco|sqlite|armazenamento|storage|database)\b/], weight: 4 },
  { tool: 'inspector_sources', when: [/\b(breakpoint|ponto de parada|depurador|debugger|step|passo a passo|continua a execucao|despausa|resume|pausa|pause|evaluate|roda isso|codigo fonte|scripts da pagina)\b/], weight: 4 },
  { tool: 'inspector_performance', when: [/\b(memoria|memory|heap|desempenho|performance|vazamento|leak|listeners)\b/], weight: 4, hears: said => ({ ...(/\b(gc|lixo|garbage)\b/.test(said) ? { gc: true } : {}) }) },
  { tool: 'inspector_store', when: [/\b(store|redux|ngrx)\b/], weight: 4 },
  { tool: 'device_capabilities', when: [/\b(o que|what)\b.*\b(pode|consegue|can)\b|\bcapacidades\b|\bcapabilities\b|\bsuporta\b/], weight: 4, hears: said => ({ ...(/\b(tenta de novo|retry|verifica de novo|recomeca)\b/.test(said) ? { retry: true } : {}) }) },
  { tool: 'device_observe', when: [/\b(le|ler|observa|observar|olha|olhar|mostra|ve|read|observe|look)\b.*\b(tela|screen)\b|\bo que (tem|esta) na tela\b|\bwhat s on (the )?screen\b/], weight: 4, hears: said => ({ ...(/\b(print|foto|imagem|screenshot)\b/.test(said) ? { screenshot: true } : {}) }) },
  { tool: 'device_flow', when: [(_said, text) => stepsOf(text) !== undefined], weight: 9, hears: (_said, text) => ({ steps: stepsOf(text) }) },
  { tool: 'device_flow', when: [GO_TO], weight: 5, hears: (_said, text, slots) => { const name = slots.quoted ?? text.match(PLACE)?.[1]?.trim(); return name ? { goTo: name } : {}; } },
  { tool: 'project_screens', when: [/\b(caminhos? salvos?|avisos? conhecidos?|telas? conhecidas?|saved paths?|known (?:notices|screens))\b/], not: GO_TO, weight: 6 },
  { tool: 'device_act', when: [ACTS], not: /\b(rede|internet|network|conexao|fonte|font|permissao)\b/, weight: 3, hears: act },
  { tool: 'device_app', when: [/\b(apps|aplicativos)\b.*\b(instalados|installed)\b|\bestado do app\b|\b(lista|quais)\b.*\bapps\b/], weight: 4, hears: said => ({ op: /\b(estado|state)\b/.test(said) ? 'state' : 'list' }) },
  { tool: 'device_environment', when: [(_said, text) => 'steps' in interpretEnvironment(text)], not: /\b(runner|espaco|disco|disk|space|sessao|sessoes|session)\b/, weight: 4 },
  { tool: 'device_wait', when: [WAITS], weight: 4, hears: (said, _text, slots) => ({ for: waits(said, slots) }) },
  { tool: 'session_capture', when: [/\b(tira|tirar|faz|fazer|captura|capturar|take|capture)\b/, /\b(print|screenshot|captura|foto da tela)\b/], weight: 4 },
  { tool: 'session_screenshot', when: [/\b(ultima|last)\b/, /\b(captura|print|screenshot)\b/], weight: 5 },
  { tool: 'session_record_start', when: [/\b(grava|gravar|record|comeca a gravar|inicia gravacao)\b/], not: /\b(para|parar|pare|encerra|termina|stop|finaliza)\b/, weight: 4 },
  { tool: 'session_record_stop', when: [/\b(para|parar|pare|encerra|termina|stop|finaliza)\b/, /\b(gravacao|gravar|recording|video)\b/], weight: 5 },
  { tool: 'session_evidence', when: [/\b(evidencias?|evidence|jira)\b/], weight: 4 },
  { tool: 'cache_estimate', when: [/\b(quanto|how much)\b/, /\b(espaco|ocupa|ocupado|space|disk|disco|uses?)\b/], weight: 4, hears: said => ({ items: cleanupItems(said) }) },
  { tool: 'cache_prune', when: [CLEAN], weight: 2, hears: said => ({ items: cleanupItems(said) }) },
  { tool: 'cache_prune', when: [CLEAN, /\b(espaco|space|disco|disk|antigos|antigas|old|dependencias|node|sdk|registros|gravacoes|copias|live reload|runner)\b/], weight: 5, hears: said => ({ items: cleanupItems(said) }) },
  { tool: 'cache_prune', when: [CLEAN, /\bcache\b/], weight: 4, hears: said => ({ items: cleanupItems(said) }) },
  { tool: 'session_remove', when: [MAKE, SESSION_WORD], weight: 5, hears: said => ({ ...(/\b(todas|all|as paradas|sessoes paradas|stopped sessions)\b/.test(said) ? { stopped: true } : {}) }) },
  { tool: 'port_free', when: [/\b(porta|port)\s+\d{2,5}\b|:\d{4,5}\b/, /\b(libera|liberar|ocupada|ocupando|free|kill|mata|encerra|busy|in use)\b/], weight: 5, hears: (_said, _text, slots) => (slots.port ? { port: slots.port } : {}) },
  { tool: 'project_add', when: [/\b(cadastra|cadastrar|adiciona|adicionar|registra|registrar|add|register|importa)\b/, /\b(projeto|project|pasta|folder|repo)\b|\/|~/], weight: 5, hears: (_said, _text, slots) => (slots.path ? { path: slots.path } : {}) },
  { tool: 'project_remove', when: [/\b(remove|remover|tira|tirar|exclui|excluir|apaga|apagar|delete|unregister|descadastra)\b/, /\b(projeto|project)\b/], weight: 5 },
  { tool: 'code_find', when: [/\b(ache|acha|achar|encontra|encontrar|procura|procurar|busca|buscar|onde (?:fica|esta)|find|search|where|segue|seguir|caminho)\b/, /\b(codigo|code|fonte|repositorio|repository)\b/], weight: 6, hears: (said, text) => { const terms = [...text.matchAll(/["“']([^"”']{2,200})["”']/g)].map(match => match[1]); const paths = text.match(/(?:https?:\/)?\/[\w./-]+/g) ?? []; const follow = /\b(caminho|servidor|chamada|segue|seguir|follow|path|server)\b/.test(said) ? { follow: true } : {}; return terms.length || paths.length ? { terms: (terms.length ? terms : paths).slice(0, 10), ...follow } : follow; } },
  { tool: 'contract_read', when: [/\b(contrato|contract|mobile-runner\.json|configuracao do projeto)\b/, /\b(le|ler|mostra|ver|abre|read|show|qual)\b/], weight: 4 },
  { tool: 'contract_save', when: [/\b(salva|salvar|grava|gravar|atualiza|atualizar|save|write|escreve)\b/, /\b(contrato|contract|mobile-runner\.json|configuracao do projeto)\b/], weight: 5 },
  { tool: 'runner_update', when: [/\b(atualiza|atualizar|atualizado|update|upgrade|versao nova|nova versao|new version)\b/, /\brunner\b/], weight: 5,
    hears: said => ({ action: /\b(tem|ha|existe|esta atualizado|verifica|checa|check|ha atualizacao|any)\b/.test(said) ? 'check' : 'apply' }) },
  { tool: 'session_share', when: [/\b(compartilha|compartilhar|share|expoe|expose|descompartilha)\b/], weight: 4, hears: said => ({ enabled: !/\b(para|parar|pare|stop|desliga|descompartilha|fecha)\b/.test(said) }) },
  { tool: 'project_variables', when: [/\b(variaveis|variables|segredos|secrets)\b/, /\b(faltam|falta|configuradas|preenchidas|status|quais|missing|estao)\b/], weight: 4 },
];

/** Words a person says that make a phrase about a registered project, so "para a loja" and "abre o app da loja" are read as asking for that project. */
const PROJECT_TAG = ' §projeto';

/**
 * The tool a phrase asks for: the most specific intent whose words are all there. Equal intents of different tools are an ambiguity, none is a phrase the tools do not know.
 * @param {string} text @param {{ projectWords?: Set<string> }} [vocabulary]
 * @returns {{ tool: string } | { many: string[] } | { none: true }}
 */
export function route(text, { projectWords = new Set() } = {}) {
  const spoken = words(text);
  const said = spoken + (spoken.split(' ').some(word => projectWords.has(word)) ? PROJECT_TAG : '');
  const hit = (/** @type {Intent} */ intent) => intent.when.every(part => typeof part === 'function' ? part(said, text) : part.test(said)) && !intent.not?.test(said);
  const scored = INTENTS.filter(hit).map(intent => ({ tool: intent.tool, score: intent.tool === 'session_run' && said.endsWith(PROJECT_TAG) ? 9 : intent.weight }));
  const top = Math.max(0, ...scored.map(entry => entry.score));
  const tools = [...new Set(scored.filter(entry => entry.score === top).map(entry => entry.tool))];
  return tools.length === 1 ? { tool: tools[0] } : tools.length ? { many: tools } : { none: true };
}

/** What the phrase gives the tool, from the same intents that routed it; the tool's own fields stay as they were sent. @param {string} tool @param {string} text */
export function hear(tool, text) {
  const said = words(text);
  const slots = slotsOf(text);
  const entries = INTENTS.filter(intent => intent.tool === tool);
  // The intent the phrase matches says what it gives; one that does not match lends nothing (a plain "mostra os erros" is no timing search).
  const intent = entries.filter(candidate => candidate.when.every(part => typeof part === 'function' ? part(said, text) : part.test(said)) && !candidate.not?.test(said)).sort((a, b) => b.weight - a.weight)[0] ?? entries.find(candidate => candidate.hears);
  return { slots, fields: intent?.hears?.(said, text, slots) ?? {} };
}

/** The phrases a person may use, to say what is understood when nothing is. */
export const EXAMPLES = ['roda a loja no android', 'mostra os erros de rede', 'toca em "Entrar"', 'deixa sem internet', 'para a sessão da loja', 'quanto espaço o runner ocupa', 'limpa o espaço dos apps antigos',
  'apaga a sessão parada', 'a porta 4200 está ocupada, libera', 'cadastra o projeto da pasta ~/projetos/loja', 'atualiza o runner'];
