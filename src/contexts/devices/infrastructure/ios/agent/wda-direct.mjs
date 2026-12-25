// @ts-check
import { createHash } from 'node:crypto';
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rename } from '../../../../../shared/files/raw-fs.mjs';
import { deviceFailure, runLogged } from './wda-output.mjs';

const APP = 'WebDriverAgentRunner-Runner.app';
const SIGN_MS = 60 * 1000;
const INSTALL_IDLE_MS = 60 * 1000;

/** The test libraries Xcode puts inside the app: with them inside it opens only from Xcode; without them it uses the phone's own and opens by itself (iOS 17 and later). */
const XCODE_ONLY = /^(?:XC.*\.framework|Testing\.framework|libXCTestSwiftSupport\.dylib)$/;

/** What an app opened with devicectl receives in its environment. */
export const DIRECT_ENV_PREFIX = 'DEVICECTL_CHILD_';

const exists = (/** @type {string} */ file) => access(file).then(() => true, () => false);

/**
 * Opens the agent already installed on a physical iPhone, as any app is opened: measured over Wi-Fi, the first picture takes about 3 s, against 18 s or more through Xcode, which installs the app every time.
 * The copy it installs is made once from the finished build, beside it, and signed with the same certificate; the build's folder belongs to one phone, so `installed` there says that phone has it.
 * @param {{ xcrun: string, env: Record<string, string>, spawnImpl: typeof import('../../../../../shared/process/execution/child.mjs').spawn, registry: import('./wda-agent.d.mts').ProcessRegistry }} deps
 */
export function createDirectLaunch({ xcrun, env, spawnImpl, registry }) {
  const folderOf = (/** @type {string} */ xctestrun) => path.join(path.dirname(xctestrun), '..', '..', 'direct');

  async function must(/** @type {string[]} */ args, /** @type {{ timeoutMs?: number, idleMs?: number }} */ limit) {
    const run = runLogged(xcrun, args, { env, spawnImpl, registry, ...limit });
    if (await run.done !== 0) throw deviceFailure(run.tail(), 'WDA_UNAVAILABLE');
  }

  async function appOf(/** @type {string} */ xctestrun) {
    const folder = folderOf(xctestrun), app = path.join(folder, APP);
    if (await exists(app)) return app;
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const work = await mkdtemp(path.join(folder, 'partial-'));
    try {
      const copy = path.join(work, APP), libraries = path.join(copy, 'Frameworks');
      await cp(path.join(path.dirname(xctestrun), 'Debug-iphoneos', APP), copy, { recursive: true, verbatimSymlinks: true });
      await must(['codesign', '-d', `--extract-certificates=${path.join(work, 'certificate')}`, copy], { timeoutMs: SIGN_MS });
      // By its fingerprint: a renewed certificate has the name of the old one.
      const identity = createHash('sha1').update(await readFile(path.join(work, 'certificate0'))).digest('hex').toUpperCase();
      for (const name of await readdir(libraries).catch(() => /** @type {string[]} */ ([]))) if (XCODE_ONLY.test(name)) await rm(path.join(libraries, name), { recursive: true, force: true });
      await must(['codesign', '--force', '--sign', identity, '--preserve-metadata=identifier,entitlements', '--generate-entitlement-der', copy], { timeoutMs: SIGN_MS });
      await rename(copy, app);
    } finally { await rm(work, { recursive: true, force: true }); }
    return app;
  }

  return {
    /** The arguments of `xcrun` that open the agent and stay with it until it closes, printing what it says; the app is installed first when the phone does not have it, or when `again`. @param {{ xctestrun: string, coreDevice: string, bundleId: string, again?: boolean }} agent */
    async command({ xctestrun, coreDevice, bundleId, again = false }) {
      const mark = path.join(folderOf(xctestrun), 'installed');
      const app = await appOf(xctestrun);
      if (again || !await exists(mark)) {
        await must(['devicectl', 'device', 'install', 'app', '--device', coreDevice, app], { idleMs: INSTALL_IDLE_MS });
        await writeFile(mark, '');
      }
      return ['devicectl', 'device', 'process', 'launch', '--device', coreDevice, '--terminate-existing', '--console', bundleId];
    },
    /** Xcode is about to put its own copy on the phone. @param {string} xctestrun */
    replaced: xctestrun => rm(path.join(folderOf(xctestrun), 'installed'), { force: true }),
  };
}

/** What no other way of opening the agent solves: the person acts on the phone or installs what is missing. */
const PERSON_SOLVES = new Set(['IOS_DEVICE_LOCKED', 'IOS_DEVELOPER_MODE_OFF', 'IOS_DEVELOPER_APP_UNTRUSTED', 'IOS_DEVICE_NOT_TRUSTED', 'IOS_DEVICE_USB_REQUIRED', 'TOOLCHAIN_MISSING']);
export const anotherWay = (/** @type {any} */ error) => !PERSON_SOLVES.has(error?.code);
