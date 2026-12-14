// @ts-check
import { RunnerError } from '../../domain/errors.mjs';
import { iosDeviceFailure } from '../native/device-failures.mjs';

const NO_SANDBOX = 'Um iPhone de verdade não deixa o Runner mexer nisso: só o próprio app, o Ajustes ou a pessoa no aparelho mudam esse ajuste.';
const NETWORK = 'Um iPhone de verdade não tem comando para cortar ou limitar a rede: use o Modo Avião ou o Wi-Fi no Centro de Controle do aparelho.';

/** What `devicectl` printed that says what went wrong, as a code that names the action (locked, Developer Mode, trust) or the line it printed. @param {any} error */
export function devicectlFailure(error) {
  const known = iosDeviceFailure(error, 'NONE');
  if (known.code !== 'NONE') return known;
  const text = `${error?.stdout ?? ''}\n${error?.stderr ?? ''}\n${error?.message ?? ''}`;
  const line = text.split(/\r?\n/).map(item => item.replace(/^\s*(?:ERROR|error):?\s*/, '').trim()).find(item => item && !/^(Command failed|\{|\}|"|\[|\])/.test(item));
  return new RunnerError('DEVICE_OPERATION_FAILED', { reason: (line ?? 'sem resposta do iPhone').slice(0, 200) });
}

/**
 * What changes a real iPhone's own state, over `xcrun devicectl` (read from `xcrun devicectl help device <subcommand>` on this Mac): launch, terminate,
 * install, uninstall, state and the list of apps. iOS gives no command for location, permissions, network, the system theme, notifications or the app's data, so
 * those say why. `devicectl(args, timeoutMs)` returns the `result` of its JSON file; `terminate(app)` and `running(app)` are the Runner's own helpers; `rotate` is the agent's.
 * @param {{ devicectl: (args: string[], timeoutMs?: number) => Promise<any>, deviceId: string, appId?: string, terminate: (app: string) => Promise<void>, running: (app: string) => Promise<boolean | undefined>,
 *   rotate?: (orientation: 'portrait' | 'landscape') => Promise<void> }} deps
 */
export function createDevicectlOps({ devicectl, deviceId, appId, terminate, running, rotate }) {
  async function call(/** @type {string[]} */ args, timeoutMs = 30000) {
    try { return await devicectl(args, timeoutMs); } catch (error) { throw devicectlFailure(error); }
  }
  const needApp = (/** @type {any} */ app) => { if (!app) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o app: esta sessão não tem um app conhecido.' }); return app; };
  const no = (/** @type {string} */ reason) => ({ unsupported: reason });
  return {
    via: 'ios-device',
    appId,

    'app.launch': { run: async (/** @type {any} */ { app }) => { await call(['device', 'process', 'launch', '--device', deviceId, needApp(app)], 60000); } },
    'app.terminate': { run: async (/** @type {any} */ { app }) => { await terminate(needApp(app)); } },
    'app.install': { run: async (/** @type {any} */ { path: file }) => {
      if (file.endsWith('.apk')) throw new RunnerError('ARGUMENT_INVALID', { reason: 'No iPhone instale um .ipa ou um .app (um .apk é do Android).' });
      await call(['device', 'install', 'app', '--device', deviceId, file], 300000);
    } },
    'app.uninstall': { run: async (/** @type {any} */ { app }) => { await call(['device', 'uninstall', 'app', '--device', deviceId, needApp(app)], 60000); } },
    'app.clear_data': no('O iPhone não tem comando que limpe os dados de um app: desinstale e instale de novo.'),
    'app.state': { run: async (/** @type {any} */ { app }) => {
      const state = await running(needApp(app));
      if (state === undefined) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'o iPhone não respondeu se o app está aberto' });
      return { app, running: state };
    } },
    'app.list': { run: async () => {
      const { apps = [] } = await call(['device', 'info', 'apps', '--device', deviceId]);
      return { apps: apps.map((/** @type {any} */ item) => item.bundleIdentifier).filter(Boolean).sort().slice(0, 300) };
    } },
    'app.open_url': no('O Runner não tem como abrir um endereço no iPhone de fora do app; abra o Safari com device_app launch e digite o endereço.'),

    'location.set': no('O iPhone não aceita localização simulada por comando: só o Simulador aceita.'),
    'location.clear': no('O iPhone não aceita localização simulada por comando: só o Simulador aceita.'),

    'permissions.grant': no(NO_SANDBOX), 'permissions.revoke': no(NO_SANDBOX), 'permissions.reset': no(NO_SANDBOX),

    'network.offline': no(NETWORK), 'network.wifi': no(NETWORK), 'network.data': no(NETWORK), 'network.throttle': no(NETWORK), 'network.reset': no(NETWORK),

    'environment.font_scale': no('O tamanho do texto do iPhone muda em Ajustes; o Runner não tem comando para isso.'),
    'environment.content_size': no('O tamanho do texto do iPhone muda em Ajustes; o Runner não tem comando para isso.'),
    'environment.display': no('A tela de um iPhone de verdade tem o tamanho do modelo.'),
    'environment.display_reset': no('A tela de um iPhone de verdade tem o tamanho do modelo.'),
    'environment.viewport': no('Só existe no navegador da sessão web; no aparelho use environment.display.'),
    'environment.viewport_reset': no('Só existe no navegador da sessão web; no aparelho use environment.display.'),

    'system.rotation': rotate ? { degraded: 'Gira o app que está aberto; a Tela de Início do iPhone não gira. Depende do agente do iOS.', run: async (/** @type {any} */ { orientation }) => {
      if (orientation === 'auto') throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'O iOS não tem rotação automática por comando: escolha portrait ou landscape.' });
      await rotate(orientation);
    } } : no('A rotação do iPhone precisa do agente do iOS, que não está disponível.'),
    'system.notification': no('O iPhone não recebe uma notificação de teste por comando: só o Simulador recebe.'),
    'system.status_bar': no('A barra de status de um iPhone de verdade não pode ser alterada.'),
    'system.status_bar_clear': no('A barra de status de um iPhone de verdade não pode ser alterada.'),
    'system.biometric': no('Face ID e Touch ID de um iPhone de verdade só a pessoa aciona.'),
  };
}
