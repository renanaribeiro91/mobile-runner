// @ts-check
import { LIVE_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { ToolError } from '../../server/calls/tool-error.mjs';
import { compact, hints, sleep, string, text } from '../../server/kit/tool-kit.mjs';
import { CONFIRM } from '../../server/kit/tool-kit.constants.mjs';
import { UPDATE_POLL_MS } from './runner.tools.constants.mjs';

/** The Runner itself. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
export const runnerTools = [
  { name: 'runner_status', annotations: hints('Estado do Runner', true), description: 'Diz se o Mobile Runner está aberto e quantos projetos e sessões ativas ele tem.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, call, version) {
      const before = /** @type {any} */ (call).opened ?? 0;
      const [projects, sessions] = await Promise.all([call('catalog.list', {}), call('session.list', {})]);
      // The Runner opens itself when closed: say so, so "open" never hides that it was closed a moment ago.
      return text(compact({ open: true, openedNow: (/** @type {any} */ (call).opened ?? 0) > before || undefined, version, projects: projects.length, activeSessions: sessions.filter((/** @type {any} */ session) => LIVE_STATES.has(session.state)).length }));
    } },
  { name: 'runner_update', annotations: hints('Atualizar o Runner', false, false, true), description: 'Atualiza o próprio Runner. action check diz se há versão nova; prepare baixa e prepara a versão nova e espera ficar pronta; apply faz tudo (confere, prepara, espera) e troca a versão: só com o sim da pessoa na janela (a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código) e sem sessão em andamento. O Runner reabre sozinho ao terminar.',
    inputSchema: { type: 'object', properties: { action: { enum: ['check', 'prepare', 'apply'], description: 'check (padrão), prepare ou apply.' }, confirm: string(CONFIRM),
      waitSeconds: { type: 'integer', minimum: 0, maximum: 240, description: 'Quanto esperar a versão ficar pronta (padrão 240).' } }, additionalProperties: false },
    async run(args, call) {
      const action = args.action ?? 'check';
      const found = await call('update.check', {});
      const state = await call('update.status', {});
      if (!found.available && state.step !== 'ready') return text(`O Runner já está na versão ${found.current}, a mais recente.`);
      if (action === 'check') return text(`Versão ${found.latest} disponível (a atual é ${found.current}).${found.notes ? `\n${found.notes}` : ''}`);
      if (state.step !== 'ready') {
        // Already preparing: only wait. Asking again would be a second preparation, and the window would show it as a failure.
        if (['idle', 'failed', 'applied', undefined].includes(state.step)) await call('update.prepare', { version: found.latest });
        const end = Date.now() + Math.min(args.waitSeconds ?? 240, 240) * 1000;
        for (;;) {
          const now = await call('update.status', {});
          if (now.step === 'failed') throw new ToolError(now.code ?? 'UPDATE_PREPARE_FAILED');
          if (now.step === 'ready') break;
          if (Date.now() >= end) return text(`A versão ${found.latest} ainda está sendo preparada (etapa ${now.step}). Chame runner_update de novo para continuar esperando.`);
          await sleep(UPDATE_POLL_MS);
        }
      }
      if (action === 'prepare') return text(`A versão ${found.latest} está pronta. Para trocar, chame runner_update com action apply.`);
      await call('update.apply', { ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(`Atualizando para a versão ${found.latest}. O Runner reabre quando terminar.`);
    } },
];
