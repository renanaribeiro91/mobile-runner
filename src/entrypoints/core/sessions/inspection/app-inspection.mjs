import path from 'node:path';
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { createInspector } from '../../../../contexts/observation/application/inspector/hub/inspector.mjs';
import { databasesFor } from '../../../../contexts/observation/infrastructure/inspector/storage/databases.mjs';
import { createInspectorHub } from '../../../../contexts/observation/infrastructure/inspector/connection/hub.mjs';
import { openCopy, sweepCopies } from '../../../../contexts/observation/infrastructure/inspector/storage/sqlite.mjs';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { productRoot } from '../../../../shared/files/paths/paths.mjs';

/** The inspector and the page it looks at. */
export function createAppInspection(core) {
  // A project a session links is started like any other session, so it is listed and announces its changes.
  const inspectorDir = path.join(productRoot, 'dist/inspector');
  void sweepCopies();
  const inspector = createInspector({ hub: createInspectorHub({ assetsDir: path.join(inspectorDir, 'ui'), onInspectMode: (sessionId, on) => core.window.emit('inspector.inspectMode', { sessionId, on }) }), linkOf: inspectorLink,
    // The iPhone's WebKit Web Inspector connection (the Simulator always, the iPhone on the cable) reads what the page agent cannot: HttpOnly cookies.
    webkitOf: sessionId => core.sessions.coordinator.get(sessionId)?.platform === 'ios' ? core.sessions.coordinator.pageOf(sessionId) : undefined,
    databasesOf: async sessionId => { const live = core.sessions.coordinator.get(sessionId); return live ? databasesFor({ platform: live.platform, device: live.device?.id, appId: live.artifact?.appId }) : undefined; }, openCopy });
  /** The page the inspector looks at: the session's own browser window, the Android WebView's DevTools socket, or the agent the Live Reload route injects (always the case on an iPhone). */
  const watchedAgents = new WeakSet();
  const watchedPages = new Map();
  async function inspectorLink(sessionId) {
    const live = core.sessions.coordinator.get(sessionId);
    if (!isRunning(live)) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
    if (live.platform === 'web') return { via: 'web', link: { command: (method, params) => core.window.webBridge.command(sessionId, method, params, true), subscribe: handler => core.window.webBridge.subscribe(sessionId, handler) } };
    const page = live.platform === 'android' ? core.sessions.coordinator.pageOf(sessionId) : undefined;
    if (page) {
      if (!watchedPages.has(sessionId)) watchedPages.set(sessionId, core.sessions.coordinator.watchPage(sessionId, attached => core.window.emit('inspector.state', { sessionId, state: attached ? 'ready' : 'restarting' })));
      return { via: 'cdp', link: page };
    }
    const agent = core.sessions.coordinator.agentOf(sessionId);
    if (agent && !watchedAgents.has(agent)) {
      watchedAgents.add(agent);
      agent.observe(state => core.window.emit('inspector.state', { sessionId, state: state === 'lost' ? 'restarting' : 'ready' }));
    }
    const reason = 'Este app foi instalado sem Live Reload: o inspetor lê a página pela rota do Live Reload. Rode a sessão com Live Reload.';
    if (!agent) throw new RunnerError('INSPECTOR_UNAVAILABLE', { reason });
    const link = await agent.want(10000);
    if (!link) throw new RunnerError('INSPECTOR_FAILED', { reason: agent.listening()
      ? 'O Mac chamou o app e a página dele não respondeu em 10 s. Confira se a tela do iPhone está ligada e com o app aberto, e se o iPhone ainda alcança o Mac pela rede.'
      : 'Nenhuma página do app está ligada ao Live Reload do Mac agora. Confira se o iPhone alcança o Mac pela rede (uma VPN pode bloquear) e recarregue o app.' });
    return { via: 'agent', link };
  }

  return { inspectorDir, inspector, watchedPages };
}
