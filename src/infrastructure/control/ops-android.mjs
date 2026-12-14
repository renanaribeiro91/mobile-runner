// @ts-check
import { RunnerError } from '../../domain/errors.mjs';

const PHYSICAL = 'Só existe no emulador: um aparelho de verdade não aceita esse comando.';
const NO_COMMAND = /Unknown command|unknown command|Can't find service|No shell command implementation|inaccessible or not found/;
const PROBLEM = /(^|\n)\s*(Error\b|Exception\b|Failure\b|Failed\b|KO\b|Usage:|java\.lang\.\w+|Security exception|No activities found)/i;
const ROTATION = { portrait: ['lock', '0'], landscape: ['lock', '1'], auto: ['free'] };
const ANDROID_DEPENDS = 'depende da versão do Android';

/** One argument for the device's shell: adb joins its arguments into one command line, so anything the agent supplied goes in single quotes. */
export const quoted = (/** @type {unknown} */ value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

/**
 * What changes an Android device's own state, over adb only (nothing is installed on the device). Every command comes from the Android sources;
 * one the device does not have answers "unsupported" with the reason, never a silent no-op.
 * `adb(args, timeoutMs)` runs adb on this device; `emulator` tells a virtual device (console commands) from a real one.
 * @param {{ adb: (args: string[], timeoutMs?: number) => Promise<string>, emulator: boolean, appId?: string }} deps
 */
export function createAndroidOps({ adb, emulator, appId }) {
  async function call(/** @type {string[]} */ args, timeoutMs = 15000) {
    let output;
    try { output = String(await adb(args, timeoutMs) ?? ''); }
    catch (error) { throw failure(`${/** @type {any} */ (error)?.stdout ?? ''}${/** @type {any} */ (error)?.stderr ?? ''}` || String(/** @type {any} */ (error)?.message ?? '')); }
    if (PROBLEM.test(output) || NO_COMMAND.test(output)) throw failure(output);
    return output;
  }
  const shell = (/** @type {string[]} */ args, timeoutMs) => call(['shell', ...args], timeoutMs);
  const console_ = (/** @type {string[]} */ args) => call(['emu', ...args]);
  /** The app an op acts on: the one asked for, else the session's; with neither there is nothing to act on. */
  const needApp = (/** @type {any} */ app) => { if (!app) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o app: esta sessão não tem um app conhecido.' }); return app; };
  const onlyEmulator = (/** @type {(params: any) => Promise<any>} */ run) => emulator ? { run } : { unsupported: PHYSICAL };

  const operations = {
    via: 'android',
    appId,

    'app.launch': { run: async (/** @type {any} */ { app }) => { await shell(['monkey', '-p', needApp(app), '-c', 'android.intent.category.LAUNCHER', '1']); } },
    'app.terminate': { run: async (/** @type {any} */ { app }) => { await shell(['am', 'force-stop', needApp(app)]); } },
    'app.install': { run: async (/** @type {any} */ { path }) => { await call(['install', '-r', '-t', path], 300000); } },
    'app.uninstall': { run: async (/** @type {any} */ { app }) => { await shell(['pm', 'uninstall', needApp(app)]); } },
    'app.clear_data': { run: async (/** @type {any} */ { app }) => { await shell(['pm', 'clear', needApp(app)]); } },
    'app.state': { run: async (/** @type {any} */ { app }) => {
      const pids = await shell(['pidof', needApp(app)]).then(output => output.trim(), () => '');
      return { app, running: /^\d+/.test(pids) };
    } },
    'app.list': { run: async () => ({ apps: (await shell(['pm', 'list', 'packages', '-3'])).split(/\r?\n/).map(line => line.replace(/^package:/, '').trim()).filter(Boolean).sort().slice(0, 300) }) },
    'app.open_url': { run: async (/** @type {any} */ { url }) => { await shell(['am', 'start', '-a', 'android.intent.action.VIEW', '-d', quoted(url)]); } },

    'location.set': onlyEmulator(async (/** @type {any} */ { latitude, longitude }) => { await console_(['geo', 'fix', String(longitude), String(latitude)]); }),
    'location.clear': { unsupported: 'O emulador não tem como voltar ao GPS dele sem reiniciar; defina outra localização com location.set.' },

    'permissions.grant': { run: async (/** @type {any} */ { app, permission }) => { await shell(['pm', 'grant', needApp(app), permission]); } },
    'permissions.revoke': { run: async (/** @type {any} */ { app, permission }) => { await shell(['pm', 'revoke', needApp(app), permission]); } },
    'permissions.reset': { unsupported: 'O Android só restaura as permissões de todos os apps de uma vez; para um app, retire as dele com permissions.revoke.' },

    'network.offline': { run: async (/** @type {any} */ { enabled }) => { await shell(['cmd', 'connectivity', 'airplane-mode', enabled ? 'enable' : 'disable']); }, degraded: `O modo avião por comando ${ANDROID_DEPENDS}.` },
    'network.wifi': { run: async (/** @type {any} */ { enabled }) => { await shell(['cmd', 'wifi', 'set-wifi-enabled', enabled ? 'enabled' : 'disabled']); }, degraded: `O comando do Wi-Fi ${ANDROID_DEPENDS}.` },
    'network.data': { run: async (/** @type {any} */ { enabled }) => { await shell(['cmd', 'phone', 'data', enabled ? 'enable' : 'disable']); }, degraded: `O comando de dados móveis é de teste e ${ANDROID_DEPENDS}.` },
    'network.throttle': emulator ? { degraded: 'No emulador novo o Wi-Fi passa por outra camada e pode ignorar a limitação; a rede móvel vale.',
      run: async (/** @type {any} */ { profile, downloadKbps, uploadKbps, latencyMs }) => {
        if (!profile && downloadKbps === undefined && uploadKbps === undefined && latencyMs === undefined) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga profile, as velocidades ou latencyMs.' });
        if (profile) await console_(['network', 'speed', profile]);
        else if (downloadKbps !== undefined || uploadKbps !== undefined) await console_(['network', 'speed', `${uploadKbps ?? downloadKbps}:${downloadKbps ?? uploadKbps}`]);
        if (latencyMs !== undefined) await console_(['network', 'delay', String(latencyMs)]);
      } } : { unsupported: PHYSICAL },
    'network.reset': emulator ? { run: async () => { await console_(['network', 'speed', 'full']); await console_(['network', 'delay', 'none']); } } : { unsupported: PHYSICAL },

    'environment.font_scale': { run: async (/** @type {any} */ { scale }) => { await shell(['settings', 'put', 'system', 'font_scale', String(scale)]); } },
    'environment.content_size': { unsupported: 'No Android o tamanho do texto é a escala de fonte: use environment.font_scale.' },
    'environment.display': { run: async (/** @type {any} */ { width, height, density }) => {
      await shell(['wm', 'size', `${width}x${height}`]);
      if (density !== undefined) await shell(['wm', 'density', String(density)]);
    } },
    'environment.display_reset': { run: async () => { await shell(['wm', 'size', 'reset']); await shell(['wm', 'density', 'reset']); } },
    'environment.viewport': { unsupported: 'Só existe no navegador da sessão web; no aparelho use environment.display.' },
    'environment.viewport_reset': { unsupported: 'Só existe no navegador da sessão web; no aparelho use environment.display.' },

    'system.rotation': { run: async (/** @type {any} */ { orientation }) => { await shell(['wm', 'user-rotation', ...ROTATION[/** @type {keyof typeof ROTATION} */ (orientation)]]); }, degraded: `O comando de rotação ${ANDROID_DEPENDS}.` },
    'system.notification': { run: async (/** @type {any} */ { title, text }) => {
      await shell(['cmd', 'notification', 'post', ...(title ? ['-t', quoted(title)] : []), 'mobile-runner', quoted(text)]);
    } },
    'system.status_bar': { unsupported: 'O Android não tem uma barra de status que o Runner consiga fixar; isso existe no Simulador do iOS.' },
    'system.status_bar_clear': { unsupported: 'O Android não tem uma barra de status que o Runner consiga fixar; isso existe no Simulador do iOS.' },
    'system.biometric': onlyEmulator(async (/** @type {any} */ { action, id = 1 }) => { await console_(action === 'touch' ? ['finger', 'touch', String(id)] : ['finger', 'remove']); }),
  };
  return operations;
}

/** The device said no: a command it does not have is "unsupported"; anything else is a refusal with the first line it printed. */
function failure(/** @type {string} */ output) {
  if (NO_COMMAND.test(output)) return new RunnerError('OPERATION_UNSUPPORTED', { reason: 'Este Android não tem o comando para isso.' });
  const first = output.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? 'sem resposta do aparelho';
  return new RunnerError('DEVICE_OPERATION_FAILED', { reason: first.slice(0, 200) });
}
