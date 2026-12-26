import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { iosDeviceFailure } from '../../../connection/failures/device-failures.mjs';
import { coreDeviceId, iphoneTransport } from '../devicectl/physical-iphone.mjs';
import { devicectl } from '../devicectl/devicectl.mjs';
import { IPHONE_PROGRESS_IDLE_MS, IPHONE_START_IDLE_MS } from './iphone-app.constants.mjs';

/** Installs on an iPhone with real progress: devicectl's percentages become `onProgress` messages (every 10%), a transfer silent for seconds is cut, tried once more, and then reported by its cause. */
export async function installOnIphone(device, artifact, { signal, onProgress, ctl = devicectl, transportOf = iphoneTransport } = {}) {
  const id = coreDeviceId(device);
  let announced = -10;
  for (let attempt = 0; ; attempt++) {
    const quiet = new AbortController();
    const forward = () => quiet.abort();
    signal?.addEventListener('abort', forward, { once: true });
    let last = Date.now(), seen = false, stalled = false;
    const watch = setInterval(() => { if (seen && Date.now() - last > IPHONE_PROGRESS_IDLE_MS) { stalled = true; quiet.abort(); } }, 2000);
    watch.unref?.();
    try {
      return await ctl(['device', 'install', 'app', '--device', id, artifact], 300000, { idleMs: IPHONE_START_IDLE_MS, signal: quiet.signal, quiet: false, onOutput: text => {
        last = Date.now();
        const percent = [...text.matchAll(/(\d{1,3})\s?%/g)].map(match => Number(match[1])).filter(value => value <= 100).pop();
        if (percent === undefined) return;
        seen = true;
        if (percent >= announced + 10 || percent === 100) { announced = percent; onProgress?.(`Enviando o app ao iPhone… ${percent}%`); }
      } });
    } catch (error) {
      if (signal?.aborted) throw error;
      const cut = stalled || error?.idle;
      const wired = (cut || iosDeviceFailure(error, 'APP_INSTALL_FAILED').code === 'IOS_CONNECTION_LOST') ? await transportOf(id).catch(() => undefined) === 'wired' : undefined;
      if ((cut || wired !== undefined) && attempt < 1) { onProgress?.(wired ? 'A conexão com o iPhone oscilou. Tentando de novo…' : 'O envio ao iPhone parou. Tentando de novo…'); announced = -10; continue; }
      throw cut ? new RunnerError(wired ? 'IOS_CONNECTION_LOST' : 'IOS_INSTALL_STALLED') : error;
    } finally { clearInterval(watch); signal?.removeEventListener('abort', forward); }
  }
}

/** Removes an app from an iPhone when it is a development build (`builtByDeveloper`) or the person allowed it; `kept` says why it stayed. */
export async function removeIphoneApp(device, appId, { ctl = devicectl, confirm } = {}) {
  const id = coreDeviceId(device);
  const { apps = [] } = await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId]).catch(() => ({}));
  const app = apps.find(item => item.bundleIdentifier === appId);
  if (!app) return { reinstalled: false };
  if (app.builtByDeveloper !== true && !(await confirm?.({ appId, device, source: 'store' }))) return { reinstalled: false, kept: 'store' };
  await ctl(['device', 'uninstall', 'app', '--device', id, appId]).catch(() => {});
  return { reinstalled: true };
}

/** Where an iPhone app's executable lives. It holds while the app stays installed; a reinstall moves it to a new container, so a miss asks again. @type {Map<string, string>} */
const appUrls = new Map();

/**
 * The status of an app on a physical iPhone with one CoreDevice call per reading (its running processes). Only a reading that failed asks anything else:
 * whether the iPhone is still reachable, which is what tells 'DEVICE_LOST' from a call that merely did not answer.
 */
export function physicalAppStatus(device, appId, ctl = devicectl) {
  const key = `${coreDeviceId(device)}/${appId}`;
  if (!asking.has(key)) asking.set(key, readPhysicalAppStatus(device, appId, ctl).finally(() => asking.delete(key)));
  return asking.get(key);
}

/** The reading in progress per app: whoever asks while one runs gets its answer, so a device never has two readings at once. @type {Map<string, Promise<any>>} */
const asking = new Map();

async function readPhysicalAppStatus(device, appId, ctl) {
  const id = coreDeviceId(device), key = `${id}/${appId}`;
  try {
    const where = async () => {
      const found = (await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId])).apps?.[0]?.url;
      if (found) appUrls.set(key, found); else appUrls.delete(key);
      return found;
    };
    const cached = appUrls.get(key);
    let url = cached ?? await where();
    const { runningProcesses = [] } = await ctl(['device', 'info', 'processes', '--device', id]);
    const runs = at => Boolean(at) && runningProcesses.some(process => process.executable?.startsWith(at));
    if (!runs(url) && cached) url = await where();
    return runs(url) ? 'OPEN' : 'CLOSED';
  } catch {
    const listed = await ctl(['list', 'devices']).catch(() => null);
    if (!listed) return undefined;
    const found = (listed.devices ?? []).find(item => item.identifier === id);
    return !found || found.connectionProperties?.tunnelState === 'unavailable' ? 'DEVICE_LOST' : undefined;
  }
}
