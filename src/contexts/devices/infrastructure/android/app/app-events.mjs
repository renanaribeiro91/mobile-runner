// @ts-check
import { exec, spawn as nodeSpawn } from '../../../../../shared/process/execution/child.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { onDevice } from '../adb/adb-address.mjs';

const TAGS = ['wm_set_resumed_activity', 'am_set_resumed_activity', 'am_crash', 'am_anr'];
/** @type {[RegExp, string][]} */
const PLACES = [[/permissioncontroller|packageinstaller/i, 'permission'], [/camera/i, 'camera'], [/photopicker|providers\.media|gallery|photos/i, 'gallery'], [/documentsui/i, 'files'],
  [/chrome|browser|firefox|opera|emmx/i, 'browser'], [/settings/i, 'settings'], [/launcher|quickstep/i, 'home']];

/** One line of the system's event log as what happened to the app: it left for another one, came back, asked for a permission, closed by itself or froze. @param {string} line @param {string} appId */
export function appEvent(line, appId) {
  const found = /\b(\w+)\s*:\s*\[(.*)\]\s*$/.exec(line);
  if (!found || !TAGS.includes(found[1])) return null;
  const fields = found[2].split(',');
  if (found[1] === 'am_crash' || found[1] === 'am_anr') return fields.some(field => field.trim() === appId) ? { action: found[1] === 'am_crash' ? 'closed' : 'frozen' } : null;
  const owner = fields.find(field => field.includes('/'))?.split('/')[0].trim();
  if (!owner) return null;
  if (owner === appId) return { action: 'back' };
  const place = PLACES.find(([name]) => name.test(owner))?.[1] ?? 'other';
  return place === 'permission' ? { action: 'asking' } : { action: 'away', place };
}

/** The permissions a person already answered for the app. @param {string} dump */
export const answersOf = dump => new Map([...dump.matchAll(/^\s*android\.permission\.(\w+): granted=(true|false), flags=\[([^\]]*)\]/gm)].map(match => [match[1], `${match[2]} ${/USER_(?:SET|FIXED)/.test(match[3])}`]));
const NAMES = /** @type {Record<string, string>} */ ({ CAMERA: 'câmera', RECORD_AUDIO: 'microfone', ACCESS_FINE_LOCATION: 'localização', ACCESS_COARSE_LOCATION: 'localização', POST_NOTIFICATIONS: 'notificações', READ_CONTACTS: 'contatos',
  READ_MEDIA_IMAGES: 'fotos', READ_MEDIA_VISUAL_USER_SELECTED: 'fotos', READ_EXTERNAL_STORAGE: 'arquivos', CALL_PHONE: 'telefone', READ_CALENDAR: 'agenda', BLUETOOTH_CONNECT: 'Bluetooth' });

/**
 * Tells what the system did around the app while someone records it, as it happens: one `adb logcat` of the event buffer, no polling. `note` receives the steps; the returned function ends it.
 * @param {{ device: string, appId: string, note: (step: { action: string, place?: string, name?: string, answer?: string, at?: number }) => void, spawn?: typeof nodeSpawn, adb?: () => Promise<string>, dump?: (adb: string) => Promise<string> }} options
 */
export function watchAppEvents({ device, appId, note, spawn = nodeSpawn, adb = () => androidTool('adb'), dump = async tool => (await exec(tool, [...onDevice(device), 'shell', 'dumpsys', 'package', appId], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 })).stdout }) {
  let stopped = false;
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let child;
  void (async () => {
    const tool = await adb();
    let known = answersOf(await dump(tool).catch(() => ''));
    if (stopped) return;
    child = spawn(tool, [...onDevice(device), 'logcat', '-b', 'events', '-v', 'epoch', '-T', '1', '-s', ...TAGS], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    child.once('error', () => {});
    let tail = '', first = true, asked = 0, outside = false;
    const answer = async (/** @type {number} */ at) => {
      const next = answersOf(await dump(tool).catch(() => ''));
      const changed = [...next].filter(([name, value]) => known.has(name) && known.get(name) !== value);
      if (next.size) known = next;
      if (stopped) return;
      const names = [...new Set(changed.map(([name]) => NAMES[name] ?? name.toLowerCase().replaceAll('_', ' ')))];
      note({ action: 'permission', at, ...(names.length ? { name: names.join(', '), answer: changed.some(([, value]) => value.startsWith('true')) ? 'granted' : 'denied' } : {}) });
    };
    child.stdout?.on('data', chunk => {
      const lines = (tail + chunk).split('\n'); tail = lines.pop() ?? '';
      for (const line of lines) {
        const event = appEvent(line.trimEnd(), appId);
        if (!event) continue;
        // The buffer opens with its last old line.
        if (first) { first = false; if (Date.now() - Number(/^\s*(\d{9,}\.\d+)/.exec(line)?.[1] ?? 0) * 1000 > 2000) continue; }
        if (event.action === 'asking') { asked ||= Date.now(); continue; }
        if (event.action === 'back') { if (asked) { void answer(asked); asked = 0; } if (outside) { outside = false; note(event); } continue; }
        if (event.action === 'away') outside = true;
        note(event);
      }
    });
  })().catch(() => { /* no adb on this machine: the page still tells its own steps */ });
  return () => { stopped = true; child?.kill(); };
}
