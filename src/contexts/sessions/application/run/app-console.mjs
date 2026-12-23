/** The console and network of the app a session opened on a device, in the logs of the session for as long as it runs. */
export function createAppConsole({ devices, notePage, observeApp, phase, recordObserved, routeKnown }) {
  /** Why the iPhone gives no inspector now, said only when there is something to know or to do. */
  async function sayUnavailable(entry, reason, isOpen) {
    const say = (code, message, severity) => phase(entry, code, message, severity).catch(() => {});
    // With Live Reload the route already records the app's console and network: the inspector only adds detail, and nothing is asked of the device.
    const viaRoute = Boolean(entry.liveProxy);
    if (reason === 'no-page') await say('APP_INSPECTOR_WAITING', viaRoute && entry.liveProxy.requests() === 0
      ? 'O app abriu no iPhone, mas a tela dele ainda não carregou: o iPhone ainda não alcançou o Mac. O Runner continua tentando e registra o console e a rede assim que carregar.'
      : 'O app abriu no iPhone, mas a tela dele ainda não carregou. O Runner continua tentando e registra o console e a rede assim que carregar.', 'info');
    else if (viaRoute) return;
    else if (reason === 'not-debuggable') await say('APP_WEBVIEW_NOT_DEBUGGABLE', 'O app está aberto, mas a tela dele não aceita depuração: o console e a rede dele não são registrados.', 'warn');
    else if (reason === 'no-app' && (await isOpen().catch(() => false))) {
      entry.state = { ...entry.state, appInspector: 'NOT_LISTED' };
      await say('APP_INSPECTOR_NOT_LISTED', 'O iPhone não listou este app para leitura do console e da rede. Se o Inspetor Web estiver desligado, ligue em Ajustes → Apps → Safari → Avançado; o registro começa sozinho assim que o app aparecer.', 'warn');
    } else if (reason === 'cable') await say('APP_INSPECTOR_NEEDS_CABLE', 'O console e a rede deste app chegam pelo Runner. Para ver Elementos e Fontes do inspetor, conecte o iPhone ao Mac com cabo USB: eles aparecem sozinhos assim que conectar.', 'warn');
    else if (reason === 'no-app') await say('APP_INSPECTOR_WAITING', 'O app não está aberto no iPhone: o console e a rede dele são registrados assim que abrir.', 'info');
    else await say('APP_INSPECTOR_UNREACHABLE', 'Não foi possível abrir a conexão do Mac com o Inspetor Web do iPhone. O Runner continua tentando: confira se o iPhone está desbloqueado e conectado ao Mac.', 'warn');
  }

  async function followConsole(entry, intent, target, receipt) {
    await entry.appObserver?.stop().catch(() => {});
    // The app's console and network go to the session logs for as long as it runs, on every platform (one collector, three transports).
    // A name denied before is routed from the page's first moment, so the app loads it at once.
    void routeKnown(entry, intent.platform, target.id).catch(() => {});
    const isOpen = () => devices.stillRunning(intent.platform, target.id, receipt.appId);
    entry.appObserver = observeApp({ platform: intent.platform, device: target.id, appId: receipt.appId, signal: entry.controller.signal,
      onPage: attached => { notePage(entry, attached, isOpen); for (const watcher of entry.pageWatchers ?? []) watcher(attached); },
      record: events => { void recordObserved(entry.id, events).catch(() => {}); },
      log: message => {
        if (entry.state.appInspector) entry.state = { ...entry.state, appInspector: undefined };
        void phase(entry, 'PHASE_APP_OBSERVE', message).catch(() => {});
      },
      onUnavailable: reason => sayUnavailable(entry, reason, isOpen) });
  }

  return { followConsole };
}
