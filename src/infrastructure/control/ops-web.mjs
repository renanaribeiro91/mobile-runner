// @ts-check
import { RunnerError } from '../../domain/errors.mjs';
import { safeUrl } from '../../domain/device-tree.mjs';
import { viewportOf } from '../../domain/device-presets.mjs';

const NO_APPS = 'Uma sessão web não tem apps: o navegador é o app. Use device_act com navigate.';
const NATIVE_ONLY = 'Só existe em aparelho Android.';
const PERMISSIONS = { geolocation: 'geolocation', notifications: 'notifications', camera: 'videoCapture', microphone: 'audioCapture', clipboard: 'clipboardReadWrite' };
const NO_LIMITS = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
/** The emulator's named speeds, as the browser's network conditions (kbps down, kbps up, latency in ms): one behaviour on every platform. */
const PROFILES = { gsm: [14, 14, 500], gprs: [40, 20, 500], edge: [236, 118, 300], umts: [1920, 384, 150], hsdpa: [14400, 5760, 100], lte: [100000, 50000, 50], full: [-1, -1, 0] };
const bytesPerSecond = (/** @type {number} */ kbps) => Math.round(kbps * 1000 / 8);

/**
 * What changes the session browser's own state, over the DevTools protocol (`command(method, params)`): geolocation, permissions of the page's
 * origin, network conditions, colour scheme, language and window size. What a browser has no equivalent for says why.
 * @param {{ command: (method: string, params?: object) => Promise<any> }} deps
 */
export function createWebOps({ command }) {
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
      await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false });
    } },
    'environment.display_reset': { run: async () => { await command('Emulation.clearDeviceMetricsOverride'); } },

    // One round trip each, in parallel: switching size never reloads the page.
    'environment.viewport': { run: async (/** @type {any} */ params) => {
      const view = viewportOf(params);
      // "fit" shrinks the zoom, never grows it, until the whole page shows in the browser window.
      if (params.fit) { const room = await command('Runner.contentSize'); view.scale = Math.min(1, room.width / view.width, room.height / view.height); }
      await Promise.all([
        command('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: view.deviceScaleFactor, mobile: view.mobile, scale: view.scale }),
        command('Emulation.setTouchEmulationEnabled', { enabled: view.touch, ...(view.touch ? { maxTouchPoints: 5 } : {}) }),
        command('Emulation.setUserAgentOverride', { userAgent: view.userAgent ?? '' }),
      ]);
      return { width: view.width, height: view.height, deviceScaleFactor: view.deviceScaleFactor, mobile: view.mobile, touch: view.touch, scale: view.scale };
    } },
    'environment.viewport_reset': { run: async () => { await Promise.all([command('Emulation.clearDeviceMetricsOverride'), command('Emulation.setTouchEmulationEnabled', { enabled: false }), command('Emulation.setUserAgentOverride', { userAgent: '' })]); } },

    'system.rotation': { unsupported: 'O navegador não gira; troque largura e altura com environment.display.' },
    'system.notification': native, 'system.biometric': native,
    'system.status_bar': { unsupported: 'O navegador não tem barra de status do aparelho.' }, 'system.status_bar_clear': { unsupported: 'O navegador não tem barra de status do aparelho.' },
  };
}
