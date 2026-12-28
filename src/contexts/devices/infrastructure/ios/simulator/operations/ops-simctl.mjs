// @ts-check
import { copyFile, cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { needApp } from '../../../../domain/control/environment/device-ops.mjs';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../../../../shared/files/paths/paths.mjs';
import { scratchDirectory } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { BIOMETRIC_ENROLLED, BIOMETRIC_SENSORS, FILES_APP, LOCAL_STORAGE, SERVICES, NOTHING_TO_TERMINATE, NETWORK, STATUS_BAR_FLAGS, TEXT_SCALES } from './ops-simctl.constants.mjs';
import { deviceFile } from '../../../files/device-file.mjs';
import { COPY_PREFIX } from '../../../files/device-file.constants.mjs';
import { RUNNER_BUNDLE_ID } from '../../agent/lifecycle/wda-manager.constants.mjs';
import { simulatorAppRunning } from '../window/simulator.mjs';
import { WEB_WINDOW_ONLY } from '../../../../domain/control/environment/device-answers.constants.mjs';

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
    else if (/^ {8}ApplicationType = User;$/.test(line) && current && current !== RUNNER_BUNDLE_ID) apps.push(current);
  }
  return apps.sort();
}

/**
 * What changes an iOS Simulator's own state, over `xcrun simctl` (nothing is installed on it). Every subcommand was read from `xcrun simctl help <subcommand>`
 * on this Mac; what simctl has no command for says why instead of guessing.
 * `simctl(verb, args, timeoutMs)` runs `xcrun simctl <verb> <this Simulator> ...args` and returns its output.
 * @param {{ simctl: (verb: string, args: string[], timeoutMs?: number) => Promise<string>, appId?: string, root?: string, attach?: (file: any, field?: number) => Promise<any> }} deps
 */
export function createSimctlOps({ simctl, appId, root = dataDir, attach = async () => undefined }) {
  async function call(/** @type {string} */ verb, /** @type {string[]} */ args, timeoutMs = 30000) {
    try { return String(await simctl(verb, args, timeoutMs) ?? ''); } catch (error) { throw simctlFailure(error); }
  }
  const installed = async (/** @type {string} */ app) => {
    if (!/ApplicationType/.test(await call('appinfo', [app]))) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: `O app ${app} não está instalado neste Simulador.` });
  };
  const no = (/** @type {string} */ reason) => ({ unsupported: reason });
  const notify = (/** @type {string[]} */ args) => call('spawn', ['notifyutil', ...args], 15000);
  const contentSize = (/** @type {string} */ size) => call('ui', ['content_size', size]);
  const terminate = async (/** @type {string} */ app) => {
    try { await simctl('terminate', [app], 30000); } catch (error) { if (!NOTHING_TO_TERMINATE.test(`${/** @type {any} */ (error)?.stderr ?? ''}${/** @type {any} */ (error)?.message ?? ''}`)) throw simctlFailure(error); }
  };
  /** The same app, installed again from a copy of itself: iOS throws the old data away with the old installation. */
  async function reinstall(/** @type {string} */ app) {
    await installed(app);
    const bundle = (await call('get_app_container', [app, 'app'])).trim(), directory = await scratchDirectory(root, 'app-');
    try {
      const copy = path.join(directory, path.basename(bundle));
      await cp(bundle, copy, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
      await terminate(app);
      await call('uninstall', [app]);
      await call('install', [copy], 300000);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  async function onMyPhone() {
    const group = LOCAL_STORAGE.exec(await call('get_app_container', [FILES_APP, 'groups']))?.[1];
    if (!group) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'este Simulador não tem o app Arquivos' });
    return path.join(group.trim(), 'File Provider Storage');
  }
  const service = (/** @type {string} */ name) => {
    if (!SERVICES.includes(name)) throw new RunnerError('ARGUMENT_INVALID', { reason: `Serviço desconhecido no iOS. Use ${SERVICES.join(', ')}.` });
    return name;
  };

  return {
    via: 'ios-simulator',
    appId,

    'app.launch': { run: async (/** @type {any} */ { app }) => { await call('launch', [needApp(app)], 60000); } },
    'app.terminate': { run: async (/** @type {any} */ { app }) => { await terminate(needApp(app)); } },
    'app.install': { run: async (/** @type {any} */ { path: file }) => {
      if (!file.endsWith('.app')) throw new RunnerError('ARGUMENT_INVALID', { reason: 'No Simulador do iOS instale um .app (um .apk é do Android).' });
      await call('install', [file], 300000);
    } },
    'app.uninstall': { run: async (/** @type {any} */ { app }) => { await call('uninstall', [needApp(app)]); } },
    'app.clear_data': { run: async (/** @type {any} */ { app }) => { await reinstall(needApp(app)); }, degraded: 'O app é instalado de novo; o que ele guardou no Keychain do iOS continua.' },
    'app.state': { run: async (/** @type {any} */ { app }) => {
      await installed(needApp(app));
      const listing = await call('spawn', ['launchctl', 'list'], 15000);
      return { app, running: simulatorAppRunning(listing, app) };
    } },
    'app.list': { run: async () => ({ apps: userApps(await call('listapps', [])).slice(0, 300) }) },
    'app.open_url': { run: async (/** @type {any} */ { url }) => { await call('openurl', [url]); } },

    'location.set': { run: async (/** @type {any} */ { latitude, longitude }) => { await call('location', ['set', `${latitude},${longitude}`]); } },
    'location.clear': { run: async () => { await call('location', ['clear']); } },

    'permissions.grant': { run: async (/** @type {any} */ { app, permission }) => { await call('privacy', ['grant', service(permission), needApp(app)]); } },
    'permissions.revoke': { run: async (/** @type {any} */ { app, permission }) => { await call('privacy', ['revoke', service(permission), needApp(app)]); } },
    'permissions.reset': { run: async () => { await call('privacy', ['reset', 'all']); } },

    'network.offline': no(NETWORK), 'network.wifi': no(NETWORK), 'network.data': no(NETWORK), 'network.throttle': no(NETWORK), 'network.reset': no(NETWORK),

    'environment.font_scale': { run: async (/** @type {any} */ { scale }) => {
      const away = (/** @type {[string, number]} */ [, size]) => Math.abs(size - scale);
      await contentSize(Object.entries(TEXT_SCALES).sort((a, b) => away(a) - away(b))[0][0]);
    } },
    'environment.content_size': { run: async (/** @type {any} */ { size }) => { await contentSize(size); } },
    'environment.display': no('O Simulador tem o tamanho do modelo que foi criado; crie outro Simulador para outro tamanho.'),
    'environment.display_reset': no('O Simulador tem o tamanho do modelo que foi criado; crie outro Simulador para outro tamanho.'),
    'environment.viewport': no(WEB_WINDOW_ONLY),
    'environment.viewport_reset': no(WEB_WINDOW_ONLY),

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
    'system.biometric': { run: async (/** @type {any} */ { action }) => {
      await notify(['-s', BIOMETRIC_ENROLLED, '1', '-p', BIOMETRIC_ENROLLED]);
      await notify(BIOMETRIC_SENSORS.flatMap(sensor => ['-p', `${sensor}.${action === 'touch' ? 'match' : 'nomatch'}`]));
    } },
    'system.add_file': { run: async (/** @type {any} */ { path: given, field }) => {
      const file = await deviceFile(given), attached = await attach(file, field);
      if (attached) return attached;
      if (file.media) { await call('addmedia', [file.path], 60000); return { place: 'Fotos, a mais recente' }; }
      const folder = await onMyPhone();
      await mkdir(folder, { recursive: true });
      await copyFile(file.path, path.join(folder, file.copy));
      return { name: file.copy, place: 'Arquivos, No Meu iPhone' };
    } },
    'system.remove_files': { degraded: 'As fotos entregues continuam na galeria do Simulador: ele não tem comando que as apague.', run: async () => {
      const folder = await onMyPhone(), names = await readdir(folder).catch(() => []);
      for (const name of names) if (name.startsWith(COPY_PREFIX)) await rm(path.join(folder, name), { force: true });
    } },
  };

}
