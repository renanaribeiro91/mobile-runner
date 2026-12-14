// @ts-check
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../domain/errors.mjs';
import { dataDir } from '../paths.mjs';
import { scratchDirectory } from '../security/paths.mjs';

const WDA_RUNNER = 'com.facebook.WebDriverAgentRunner.xctrunner';
const SERVICES = ['all', 'calendar', 'contacts-limited', 'contacts', 'location', 'location-always', 'photos-add', 'photos', 'media-library', 'microphone', 'motion', 'reminders', 'siri'];
const NOTHING_TO_TERMINATE = /found nothing to terminate/;
const NETWORK = 'O Simulador usa a rede do Mac: o Runner não consegue cortá-la nem limitá-la só para o aparelho.';
const STATUS_BAR_FLAGS = ['time', 'dataNetwork', 'wifiBars', 'cellularBars', 'operatorName', 'batteryState', 'batteryLevel'];

/** The first line simctl printed that says what went wrong; its own envelope lines ("An error was encountered...") say nothing. */
export function simctlFailure(/** @type {any} */ error) {
  const text = `${error?.stderr ?? ''}\n${error?.stdout ?? ''}\n${error?.message ?? ''}`;
  const line = text.split(/\r?\n/).map(item => item.trim()).find(item => item && !/^(An error was encountered|Underlying error|Command failed|Usage:)/.test(item));
  return new RunnerError('DEVICE_OPERATION_FAILED', { reason: (line ?? 'sem resposta do Simulador').slice(0, 200) });
}

/** The user apps of `simctl listapps` (NeXT-style property list): the bundle ids whose `ApplicationType` is `User`, without the agent the Runner installed. @param {string} listing */
export function userApps(listing) {
  const apps = [];
  let current = '';
  for (const line of listing.split(/\r?\n/)) {
    const top = /^ {4}"?([A-Za-z0-9._-]+)"? =\s+\{$/.exec(line);
    if (top) current = top[1];
    else if (/^ {8}ApplicationType = User;$/.test(line) && current && current !== WDA_RUNNER) apps.push(current);
  }
  return apps.sort();
}

/**
 * What changes an iOS Simulator's own state, over `xcrun simctl` (nothing is installed on it). Every subcommand was read from `xcrun simctl help <subcommand>`
 * on this Mac; what simctl has no command for says why instead of guessing.
 * `simctl(verb, args, timeoutMs)` runs `xcrun simctl <verb> <this Simulator> ...args` and returns its output; `rotate(orientation)` turns the screen through the agent.
 * @param {{ simctl: (verb: string, args: string[], timeoutMs?: number) => Promise<string>, appId?: string, rotate?: (orientation: 'portrait' | 'landscape') => Promise<void>, root?: string }} deps
 */
export function createSimctlOps({ simctl, appId, rotate, root = dataDir }) {
  async function call(/** @type {string} */ verb, /** @type {string[]} */ args, timeoutMs = 30000) {
    try { return String(await simctl(verb, args, timeoutMs) ?? ''); } catch (error) { throw simctlFailure(error); }
  }
  const needApp = (/** @type {any} */ app) => { if (!app) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o app: esta sessão não tem um app conhecido.' }); return app; };
  const installed = async (/** @type {string} */ app) => {
    if (!/ApplicationType/.test(await call('appinfo', [app]))) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: `O app ${app} não está instalado neste Simulador.` });
  };
  const no = (/** @type {string} */ reason) => ({ unsupported: reason });
  const service = (/** @type {string} */ name) => {
    if (!SERVICES.includes(name)) throw new RunnerError('ARGUMENT_INVALID', { reason: `Serviço desconhecido no iOS. Use ${SERVICES.join(', ')}.` });
    return name;
  };

  return {
    via: 'ios-simulator',
    appId,

    'app.launch': { run: async (/** @type {any} */ { app }) => { await call('launch', [needApp(app)], 60000); } },
    'app.terminate': { run: async (/** @type {any} */ { app }) => {
      try { await simctl('terminate', [needApp(app)], 30000); } catch (error) { if (!NOTHING_TO_TERMINATE.test(`${/** @type {any} */ (error)?.stderr ?? ''}${/** @type {any} */ (error)?.message ?? ''}`)) throw simctlFailure(error); }
    } },
    'app.install': { run: async (/** @type {any} */ { path: file }) => {
      if (!file.endsWith('.app')) throw new RunnerError('ARGUMENT_INVALID', { reason: 'No Simulador do iOS instale um .app (um .apk é do Android).' });
      await call('install', [file], 300000);
    } },
    'app.uninstall': { run: async (/** @type {any} */ { app }) => { await call('uninstall', [needApp(app)]); } },
    'app.clear_data': no('O simctl não tem um comando que limpe os dados de um app: desinstale e instale de novo, ou apague o Simulador.'),
    'app.state': { run: async (/** @type {any} */ { app }) => {
      await installed(needApp(app));
      const listing = await call('spawn', ['launchctl', 'list'], 15000);
      return { app, running: listing.split(/\r?\n/).some(line => /^\d+\s/.test(line) && line.includes(app)) };
    } },
    'app.list': { run: async () => ({ apps: userApps(await call('listapps', [])).slice(0, 300) }) },
    'app.open_url': { run: async (/** @type {any} */ { url }) => { await call('openurl', [url]); } },

    'location.set': { run: async (/** @type {any} */ { latitude, longitude }) => { await call('location', ['set', `${latitude},${longitude}`]); } },
    'location.clear': { run: async () => { await call('location', ['clear']); } },

    'permissions.grant': { run: async (/** @type {any} */ { app, permission }) => { await call('privacy', ['grant', service(permission), needApp(app)]); } },
    'permissions.revoke': { run: async (/** @type {any} */ { app, permission }) => { await call('privacy', ['revoke', service(permission), needApp(app)]); } },
    'permissions.reset': { run: async () => { await call('privacy', ['reset', 'all']); } },

    'network.offline': no(NETWORK), 'network.wifi': no(NETWORK), 'network.data': no(NETWORK), 'network.throttle': no(NETWORK), 'network.reset': no(NETWORK),

    'environment.font_scale': no('No iOS o tamanho do texto é uma categoria: use environment.content_size.'),
    'environment.content_size': { run: async (/** @type {any} */ { size }) => { await call('ui', ['content_size', size]); } },
    'environment.display': no('O Simulador tem o tamanho do modelo que foi criado; crie outro Simulador para outro tamanho.'),
    'environment.display_reset': no('O Simulador tem o tamanho do modelo que foi criado; crie outro Simulador para outro tamanho.'),
    'environment.viewport': no('Só existe no navegador da sessão web; no aparelho use environment.display.'),
    'environment.viewport_reset': no('Só existe no navegador da sessão web; no aparelho use environment.display.'),

    'system.rotation': rotate ? { degraded: 'Gira o app que está aberto; a Tela de Início do iPhone não gira. Depende do agente do iOS.', run: async (/** @type {any} */ { orientation }) => {
      if (orientation === 'auto') throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'O iOS não tem rotação automática por comando: escolha portrait ou landscape.' });
      await rotate(orientation);
    } } : no('A rotação do iOS precisa do agente do iOS, que não está disponível.'),
    'system.notification': { run: async (/** @type {any} */ { app, title, text }) => {
      await installed(needApp(app));
      const directory = await scratchDirectory(root, 'push-');
      try {
        const file = path.join(directory, 'push.json');
        await writeFile(file, JSON.stringify({ aps: { alert: { ...(title ? { title } : {}), body: text } } }), { mode: 0o600 });
        await call('push', [app, file]);
      } finally { await rm(directory, { recursive: true, force: true }); }
    } },
    'system.status_bar': { run: async (/** @type {any} */ params) => {
      const flags = STATUS_BAR_FLAGS.filter(name => params[name] !== undefined).flatMap(name => [`--${name}`, String(params[name])]);
      if (!flags.length) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga ao menos um valor da barra de status.' });
      await call('status_bar', ['override', ...flags]);
    } },
    'system.status_bar_clear': { run: async () => { await call('status_bar', ['clear']); } },
    'system.biometric': no('O simctl não tem um comando de Face ID ou Touch ID.'),
  };

}
