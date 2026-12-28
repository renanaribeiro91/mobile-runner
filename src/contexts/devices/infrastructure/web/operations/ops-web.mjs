// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { safeUrl } from '../../../domain/screen/activity/safe-url.mjs';
import { viewportOf } from '../../../domain/identity/virtual/device-presets.mjs';
import { deviceFile } from '../../files/device-file.mjs';
import { createPageAttachment } from '../../files/page-attachment.mjs';
import { NO_APPS, NATIVE_ONLY, PERMISSIONS, NO_LIMITS, PROFILES } from './ops-web.constants.mjs';

const bytesPerSecond = (/** @type {number} */ kbps) => Math.round(kbps * 1000 / 8);

/**
 * What changes the session browser's own state, over the DevTools protocol (`command(method, params)`): geolocation, permissions of the page's
 * origin, network conditions, colour scheme, language and window size. What a browser has no equivalent for says why.
 * @param {{ command: (method: string, params?: object) => Promise<any> }} deps
 */
export function createWebOps({ command }) {
  const attach = createPageAttachment({ command });
  const origin = async () => (await command('Runtime.evaluate', { expression: 'location.origin', returnByValue: true })).result.value;
  const permission = (/** @type {string} */ name) => {
    const mapped = PERMISSIONS[/** @type {keyof typeof PERMISSIONS} */ (name)];
    if (!mapped) throw new RunnerError('ARGUMENT_INVALID', { reason: `Permissão desconhecida no navegador. Use ${Object.keys(PERMISSIONS).join(', ')}.` });
    return mapped;
  };
  const apps = { unsupported: NO_APPS };
  const native = { unsupported: NATIVE_ONLY };
  const emulate = (/** @type {object} */ conditions) => command('Network.emulateNetworkConditions', conditions);

  return {
    via: 'web',
    appId: undefined,
    'app.launch': apps, 'app.terminate': apps, 'app.install': apps, 'app.uninstall': apps, 'app.clear_data': apps, 'app.state': apps, 'app.list': apps,
    'app.open_url': { run: async (/** @type {any} */ { url }) => {
      if (!safeUrl(url)) throw new RunnerError('ARGUMENT_INVALID');
      const { errorText } = await command('Page.navigate', { url });
      if (errorText) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'O navegador não conseguiu abrir o endereço.' });
    } },

    'location.set': { run: async (/** @type {any} */ { latitude, longitude }) => { await command('Emulation.setGeolocationOverride', { latitude, longitude, accuracy: 10 }); } },
    'location.clear': { run: async () => { await command('Emulation.clearGeolocationOverride'); } },

    'permissions.grant': { run: async (/** @type {any} */ { permission: name }) => { await command('Browser.grantPermissions', { permissions: [permission(name)], origin: await origin() }); } },
    'permissions.revoke': { run: async (/** @type {any} */ { permission: name }) => { await command('Browser.setPermission', { permission: { name: permission(name) }, setting: 'denied', origin: await origin() }); } },
    'permissions.reset': { run: async () => { await command('Browser.resetPermissions'); } },

    'network.offline': { run: async (/** @type {any} */ { enabled }) => { await emulate({ ...NO_LIMITS, offline: enabled }); } },
    'network.wifi': native, 'network.data': native,
    'network.throttle': { run: async (/** @type {any} */ { profile, downloadKbps, uploadKbps, latencyMs }) => {
      if (profile) {
        const [down, up, latency] = /** @type {Record<string, number[]>} */ (PROFILES)[profile];
        await emulate({ offline: false, latency: latencyMs ?? latency, downloadThroughput: (downloadKbps ?? down) > 0 ? bytesPerSecond(downloadKbps ?? down) : -1, uploadThroughput: (uploadKbps ?? up) > 0 ? bytesPerSecond(uploadKbps ?? up) : -1 });
        return;
      }
      if (downloadKbps === undefined && uploadKbps === undefined && latencyMs === undefined) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga as velocidades ou latencyMs.' });
      await emulate({ offline: false, latency: latencyMs ?? 0, downloadThroughput: downloadKbps ? bytesPerSecond(downloadKbps) : -1, uploadThroughput: uploadKbps ? bytesPerSecond(uploadKbps) : -1 });
    } },
    'network.reset': { run: async () => { await emulate(NO_LIMITS); } },

    'environment.font_scale': { unsupported: 'O navegador não tem escala de fonte do sistema; use o zoom ou display.' },
    'environment.content_size': { unsupported: 'O navegador não tem categorias de tamanho de texto do iOS; use o zoom ou display.' },
    'environment.display': { run: async (/** @type {any} */ { width, height, density }) => {
      if (density !== undefined) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'A densidade só muda em aparelho Android.' });
      await command('Runner.showPageAt', { width, height, deviceScaleFactor: 0, mobile: false, touch: false, scale: 1 });
    } },
    'environment.display_reset': { run: async () => { await command('Runner.showPageAt'); } },

    'environment.viewport': { run: async (/** @type {any} */ params) => {
      const view = viewportOf(params);
      const { scale } = await command('Runner.showPageAt', { ...view, fit: params.fit === true });
      return { width: view.width, height: view.height, deviceScaleFactor: view.deviceScaleFactor, mobile: view.mobile, touch: view.touch, scale };
    } },
    'environment.viewport_reset': { run: async () => { await command('Runner.showPageAt'); } },

    'system.add_file': { run: async (/** @type {any} */ { path, field }) => {
      const attached = await attach(await deviceFile(path), field);
      if (!attached) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'esta tela não tem campo de anexo: vá até a tela que pede o arquivo, sem tocar no botão de anexar' });
      return attached;
    } },
    'system.remove_files': { unsupported: 'No navegador o arquivo vai direto para o campo da tela: nada fica guardado.' },
    'system.notification': native, 'system.biometric': native,
    'system.status_bar': { unsupported: 'O navegador não tem barra de status do aparelho.' }, 'system.status_bar_clear': { unsupported: 'O navegador não tem barra de status do aparelho.' },
  };
}
