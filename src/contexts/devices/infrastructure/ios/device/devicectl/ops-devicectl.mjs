// @ts-check
import { needApp } from '../../../../domain/control/environment/device-ops.mjs';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { iosDeviceFailure } from '../../../connection/failures/device-failures.mjs';
import { NO_FIELD, NO_SANDBOX, NOTHING_KEPT, NETWORK, SAFARI } from './ops-devicectl.constants.mjs';
import { deviceFile } from '../../../files/device-file.mjs';
import { WEB_WINDOW_ONLY } from '../../../../domain/control/environment/device-answers.constants.mjs';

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
 * install, uninstall, state, the list of apps and an address, opened in Safari. iOS gives no command for location, permissions, network, the system theme, notifications or the app's data, so
 * those say why. `devicectl(args, timeoutMs)` returns the `result` of its JSON file; `terminate(app)` and `running(app)` are the Runner's own helpers.
 * @param {{ devicectl: (args: string[], timeoutMs?: number) => Promise<any>, deviceId: string, appId?: string, terminate: (app: string) => Promise<void>, running: (app: string) => Promise<boolean | undefined>, attach?: (file: any, field?: number) => Promise<any> }} deps
 */
export function createDevicectlOps({ devicectl, deviceId, appId, terminate, running, attach = async () => undefined }) {
  async function call(/** @type {string[]} */ args, timeoutMs = 30000) {
    try { return await devicectl(args, timeoutMs); } catch (error) { throw devicectlFailure(error); }
  }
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
    'app.open_url': { run: async (/** @type {any} */ { url }) => { await call(['device', 'process', 'launch', '--device', deviceId, '--payload-url', url, SAFARI], 60000); } },

    'location.set': no('O iPhone não aceita localização simulada por comando: só o Simulador aceita.'),
    'location.clear': no('O iPhone não aceita localização simulada por comando: só o Simulador aceita.'),

    'permissions.grant': no(NO_SANDBOX), 'permissions.revoke': no(NO_SANDBOX), 'permissions.reset': no(NO_SANDBOX),

    'network.offline': no(NETWORK), 'network.wifi': no(NETWORK), 'network.data': no(NETWORK), 'network.throttle': no(NETWORK), 'network.reset': no(NETWORK),

    'environment.font_scale': no('O tamanho do texto do iPhone muda em Ajustes; o Runner não tem comando para isso.'),
    'environment.content_size': no('O tamanho do texto do iPhone muda em Ajustes; o Runner não tem comando para isso.'),
    'environment.display': no('A tela de um iPhone de verdade tem o tamanho do modelo.'),
    'environment.display_reset': no('A tela de um iPhone de verdade tem o tamanho do modelo.'),
    'environment.viewport': no(WEB_WINDOW_ONLY),
    'environment.viewport_reset': no(WEB_WINDOW_ONLY),

    'system.notification': no('O iPhone não recebe uma notificação de teste por comando: só o Simulador recebe.'),
    'system.status_bar': no('A barra de status de um iPhone de verdade não pode ser alterada.'),
    'system.status_bar_clear': no('A barra de status de um iPhone de verdade não pode ser alterada.'),
    'system.biometric': no('Face ID e Touch ID de um iPhone de verdade só a pessoa aciona.'),
    'system.add_file': { run: async (/** @type {any} */ { path, field }) => {
      const attached = await attach(await deviceFile(path), field);
      if (!attached) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: NO_FIELD });
      return attached;
    } },
    'system.remove_files': no(NOTHING_KEPT),
  };
}
