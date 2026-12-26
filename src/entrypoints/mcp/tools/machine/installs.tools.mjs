// @ts-check
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { buildIntent, intent } from '../../request/run/run-intent.mjs';
import { compact, hints, string, text } from '../../server/kit/tool-kit.mjs';

const installView = (/** @type {any} */ operation) => compact({ id: operation.id, state: operation.state, device: operation.device?.name, platform: operation.platform, source: operation.source, error: operation.error,
  message: [errorMessages[operation.error ?? operation.warning ?? ''], operation.cleanupFailed && errorMessages.INSTALL_CLEANUP_FAILED].filter(Boolean).join(' ') || undefined, warning: operation.warning, cleanupFailed: operation.cleanupFailed, appId: operation.installed?.appId, log: operation.log?.slice(-8).map((/** @type {any} */ entry) => entry.message), at: operation.updatedAt });

/** Apps installed on a device, with no session. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const installsTools = [
  { name: 'app_install', fillsEnvironment: true, deviceFits: (/** @type {any} */ device) => device.state === 'ATTACHED', requiredWhen: (/** @type {any} */ args) => args.file ? ['device'] : [], annotations: hints('Instalar app', false, false, true), description: 'Começa a instalar um app no aparelho sem abrir sessão e devolve na hora o id da instalação: o app fica completo e funciona sem o Runner, sem observador e sem Live Reload. Acompanhe com app_install_status. Duas formas: uma Branch (project, environment, platform android ou ios e ref: o Runner compila e instala) ou um arquivo (file: caminho de um .apk, .ipa ou .app, mais device). Sem device na Branch, o Runner escolhe um e diz qual. Um arquivo só é instalado com o sim da pessoa: a primeira chamada devolve CONFIRMATION_REQUIRED; o Runner pergunta na janela e, depois do sim, repita a chamada com confirm igual ao código. Pedir de novo a mesma instalação para o mesmo aparelho devolve a que já está em andamento; aparelhos diferentes instalam juntos. Antes de instalar, confere plataforma, processador e versão do sistema com o aparelho e diz o motivo exato quando não serve. Use devices_list para escolher o aparelho.',
    inputSchema: { type: 'object', properties: { project: intent.project, environment: intent.environment, platform: { enum: ['android', 'ios'] }, variant: intent.variant, ref: string('Branch, tag ou SHA a instalar (obrigatório com project).'), device: intent.device,
      file: string('Caminho absoluto de um .apk, .ipa ou .app, no lugar de project.'), confirm: string('Código que a pessoa aprovou na janela para instalar o arquivo.') }, additionalProperties: false },
    async run(args, call) {
      if (args.file) {
        if (!args.device) throw Object.assign(new Error(), { code: 'DEVICE_SELECTION_REQUIRED' });
        return text(installView((await call('install.run', { path: args.file, device: args.device, ...(args.confirm ? { confirm: args.confirm } : {}) })).operation));
      }
      if (!args.project || !args.environment || !args.platform || !args.ref) throw Object.assign(new Error(), { code: 'COMMAND_INVALID' });
      return text(installView((await call('install.run', { intent: buildIntent(args) })).operation));
    } },
  { name: 'app_install_status', annotations: hints('Andamento da instalação', false, false, true), description: 'Mostra as instalações de app: com operation, só aquela; sem ela, todas, da mais nova para a mais antiga. state diz a etapa (QUEUED aguardando, PREPARING, BUILDING gerando, INSTALLING, VALIDATING) ou o fim (DONE, FAILED, CANCELLED, UNKNOWN quando o Runner foi fechado no meio). DONE com warning quer dizer instalado, mas o app não ficou aberto. Com cancel true, cancela a instalação indicada se ela ainda não chegou ao aparelho.',
    inputSchema: { type: 'object', properties: { operation: string('Id devolvido por app_install.'), cancel: { type: 'boolean', description: 'Cancela a instalação indicada em operation.' }, remove: { type: 'boolean', description: 'Tira da lista a instalação indicada em operation, que já terminou.' } }, additionalProperties: false },
    async run(args, call) {
      if (args.remove) {
        if (!args.operation) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
        return text(await call('install.remove', { operationIds: [args.operation] }));
      }
      if (args.cancel) {
        if (!args.operation) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
        return text(installView((await call('install.cancel', { operationId: args.operation })).operation));
      }
      const { operations } = await call('install.list', args.operation ? { operationId: args.operation } : {});
      return text(operations.map(installView));
    } },
];
