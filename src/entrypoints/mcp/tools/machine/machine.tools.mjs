// @ts-check
import { bytesText } from '../../../../shared/domain/values/size/bytes.mjs';
import { CLEANUP_ITEMS, OLD_ITEM } from '../../../../shared/domain/values/size/disk-groups.constants.mjs';
import { installableIds } from '../../../../shared/domain/devices/installable-tools.mjs';
import { ToolError } from '../../server/calls/tool-error.mjs';
import { compact, hints, string, text } from '../../server/kit/tool-kit.mjs';
import { CONFIRM } from '../../server/kit/tool-kit.constants.mjs';

const cleanupItems = process.platform === 'darwin' ? [...CLEANUP_ITEMS, OLD_ITEM] : [...CLEANUP_ITEMS.filter(item => item.id !== 'iphone'), OLD_ITEM];
const itemsField = { type: 'array', items: { enum: cleanupItems.map(item => item.id) }, description: `O que limpar: ${cleanupItems.map(item => `${item.id} (${item.name})`).join('; ')}. Sem itens, vale tudo no estimate e é preciso escolher no cache_prune.` };
const chosenItems = (/** @type {string[] | undefined} */ ids) => ids?.length ? cleanupItems.filter(item => ids.includes(item.id)) : cleanupItems;
const itemsToClear = (/** @type {string[] | undefined} */ ids) => { if (!ids?.length) throw new ToolError('ARGUMENT_INVALID'); return chosenItems(ids); };
const groupsOf = (/** @type {typeof cleanupItems} */ items) => [...new Set(items.flatMap(item => item.groups))];
/** @param {typeof cleanupItems} items @param {any} result */
function estimateText(items, result) {
  const sum = (/** @type {typeof cleanupItems[number]} */ item, /** @type {string} */ field) => item.groups.reduce((total, group) => total + (result.groups?.[group]?.[field] ?? 0), 0);
  const lines = items.filter(item => sum(item, 'bytes') > 0).map(item => `- ${item.name}: ${bytesText(sum(item, 'bytes'))}${sum(item, 'freed') ? `, libera ${bytesText(sum(item, 'freed'))}` : item.groups.some(group => result.groups?.[group]?.blocked) ? ', em uso agora' : ', guardado para a próxima execução'}. ${item.effect}`);
  return [lines.length ? 'O que o Runner ocupa:' : 'O Runner não ocupa nada que dê para liberar.', ...lines, result.blockedBy?.length ? `Sessões em andamento seguram parte disso: ${result.blockedBy.length}.` : '', result.installing ? 'Há uma instalação em andamento.' : ''].filter(Boolean).join('\n');
}

/** The tools of the machine, its disk and its ports. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const machineTools = [
  { name: 'prerequisites_check', annotations: hints('Conferir ferramentas', true), description: 'Confere as ferramentas da máquina (Git, Java, Android SDK, emulador e Android Studio, Xcode e a conta Apple nele, CocoaPods, simulador do iPhone, disco, rede), também contra o que cada projeto cadastrado pede (versão do Java e do Xcode, equipe Apple), e devolve só o que falta ou pede atenção, com a causa e a ação; optional marca o que é opcional. updates lista as versões novas do que já está instalado: só avise, e atualize se a pessoa pedir. install (com version, quando vier) é o que passar ao prerequisite_install. O Node de cada projeto aparece em session_plan.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, call) {
      const [{ prerequisites }, updates] = await Promise.all([call('doctor.run', {}), call('doctor.updates', {}).then((/** @type {any} */ found) => found?.updates ?? [], () => [])]);
      const pending = prerequisites.filter((/** @type {any} */ item) => item.status !== 'ok');
      return text({ ready: pending.every((/** @type {any} */ item) => item.status === 'warn'), pending: pending.map((/** @type {any} */ item) => compact({ id: item.id, status: item.status, optional: item.optional, message: item.message, what: item.what, action: item.action, install: item.prerequisite?.installId, version: item.version, link: item.prerequisite?.url })), ...(prerequisites.some((/** @type {any} */ item) => item.projects) ? { projects: prerequisites.flatMap((/** @type {any} */ item) => item.projects ?? []) } : {}), ...(updates.length ? { updates: updates.map((/** @type {any} */ item) => compact({ id: item.id, current: item.current, latest: item.latest, install: item.installId, note: item.note })) } : {}) });
    } },
  { name: 'prerequisite_install', annotations: hints('Instalar ferramenta', false, false, true), description: 'Instala ou conserta uma ferramenta que o Runner sabe instalar: node (com version, a do session_plan), jdk (com version, a do prerequisites_check; cada projeto usa o seu e os outros não mudam), android-sdk, android-emulator (cria o aparelho virtual), android-studio (opcional, para abrir o código Android), cocoapods, ios-simulator-runtime, git, unzip, xcode (abre a App Store), xcode-terms (aceita os termos do Xcode, da Apple: https://www.apple.com/legal/sla/docs/xcode.pdf, e termina a primeira preparação dele; como nos termos do Android, só com o sim da pessoa na janela, e o Mac pede a senha dela), xcode-open (abre o Xcode para a conta Apple); e atualiza, só a pedido da pessoa, o que o prerequisites_check trouxe em updates: xcode-update (abre a App Store), android-sdk-update (conexão com o aparelho), android-emulator-update, android-studio-update. Espera terminar (até 4 minutos): se ainda estiver instalando, devolve started e a mesma chamada continua esperando. android-sdk e android-emulator precisam de Java; eles, o android-studio e as atualizações do Android precisam de os termos do Android SDK serem aceitos pela pessoa (https://developer.android.com/studio/terms, da Google): a primeira chamada devolve CONFIRMATION_REQUIRED com um código e o Runner pergunta à pessoa na janela; só depois do sim dela, repita a chamada com confirm igual ao código. O Git no Mac e o Xcode abrem uma janela que só a pessoa conclui; no Linux o sistema pede a senha dela. Depois confira com prerequisites_check ou session_plan.',
    inputSchema: { type: 'object', properties: { id: { enum: installableIds }, version: string('Versão: do Node (ex.: 20.11.1) ou do Java (ex.: 17).'),
      confirm: string('Código que a pessoa aprovou na janela para aceitar os termos (android-sdk, android-emulator, android-studio e xcode-terms).'), cancel: { type: 'boolean', description: 'true cancela a instalação em andamento.' } }, required: ['id'], additionalProperties: false },
    async run(args, call) {
      const done = await call('doctor.install', { id: args.id, ...(args.version ? { version: args.version } : {}), ...(args.confirm ? { confirm: args.confirm } : {}), ...(args.cancel ? { action: 'cancel' } : { wait: true }) });
      if (done.status === 'failed') throw new ToolError(done.code ?? 'TOOLCHAIN_INSTALL_FAILED');
      const said = { installed: 'Instalado.', started: 'Ainda instalando. Chame de novo com os mesmos argumentos para continuar esperando.', waiting: 'Conclua no instalador do sistema que o Runner abriu; depois confira com prerequisites_check.', cancelled: 'Instalação cancelada.',
        cancelling: 'Cancelando a instalação.', 'not-running': 'Nada estava sendo instalado.' };
      return text(`${args.id}: ${/** @type {Record<string, string>} */ (said)[done.status] ?? done.status}`);
    } },
  { name: 'cache_estimate', annotations: hints('Quanto o Runner ocupa', true), description: 'Quanto espaço o Runner ocupa no disco, por categoria (dependências, Node, Android, iPhone, registros, cópias do Live Reload e apps antigos), e quanto dá para liberar agora sem atrapalhar sessões em andamento. Use antes de cache_prune.',
    choices: { items: cleanupItems }, inputSchema: { type: 'object', properties: { items: itemsField }, additionalProperties: false },
    async run(args, call) { const items = chosenItems(args.items); return text(estimateText(items, await call('cache.estimate', { groups: groupsOf(items) }))); } },
  { name: 'cache_prune', annotations: hints('Liberar espaço', false, true, true), description: 'Libera espaço do disco apagando o que o Runner baixou ou criou e refaz quando precisar (items: dependências, Node, Android, iPhone, registros, cópias do Live Reload, apps antigos). Sessões em andamento e cópias com alterações da pessoa ficam. Sempre com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código. Sem items, pergunta o que limpar; veja os tamanhos com cache_estimate.',
    choices: { items: cleanupItems }, inputSchema: { type: 'object', properties: { items: { ...itemsField, minItems: 1, description: itemsField.description.replace(' Sem itens, vale tudo no estimate e é preciso escolher no cache_prune.', ' É preciso escolher: sem itens, a resposta pergunta quais.') }, confirm: string(CONFIRM) }, required: ['items'], additionalProperties: false },
    async run(args, call) {
      const result = await call('cache.prune', { groups: groupsOf(itemsToClear(args.items)), ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text([`${bytesText(result.bytesFreed)} liberados.`, ...(result.failed ?? []).map((/** @type {any} */ item) => `${item.name} continua ocupando espaço (${item.code}).`), ...(result.kept?.length ? [`Ficaram ${result.kept.length} cópia(s) com alterações ou em uso por uma sessão.`] : [])].join('\n'));
    } },
  { name: 'port_free', annotations: hints('Liberar porta', false, true, true), description: 'Libera uma porta ocupada encerrando o programa que a usa (o nome dele aparece para a pessoa). Se a porta é de uma sessão do Runner, devolve o id dela: pare com session_stop. Porta já livre responde isso. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { port: { type: 'integer', minimum: 1, maximum: 65535, description: 'Número da porta, ex.: 4200.' }, confirm: string(CONFIRM) }, required: ['port'], additionalProperties: false },
    async run(args, call) {
      const done = await call('process.stopPortOwner', { port: args.port, ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(done.free ? `A porta ${args.port} já está livre.` : done.session ? `${done.message} Pare a sessão com session_stop session="${done.session}" e a porta se libera.` : `O programa da porta ${args.port} foi encerrado.`);
    } },
];
