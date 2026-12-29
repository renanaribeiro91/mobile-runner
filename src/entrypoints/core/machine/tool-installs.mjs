import { installAndroidEmulator } from '../../../contexts/toolchain/infrastructure/install/android/install-android-emulator.mjs';
import { installAndroidSdk, updateCommandLineTools, updateSdkPackage } from '../../../contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { installAndroidStudio } from '../../../contexts/toolchain/infrastructure/install/android/install-android-studio.mjs';
import { installStatus } from '../../../contexts/toolchain/infrastructure/install/common/archive/install-archive.mjs';
import { installCocoaPods } from '../../../contexts/toolchain/infrastructure/install/apple/cocoapods/install-cocoapods.mjs';
import { installGit } from '../../../contexts/toolchain/infrastructure/install/common/git/install-git.mjs';
import { installIosSimulatorRuntime } from '../../../contexts/toolchain/infrastructure/install/apple/simulator/install-ios-simulator.mjs';
import { installJdk } from '../../../contexts/toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { installSystemPackage } from '../../../contexts/toolchain/infrastructure/install/common/package/install-system-package.mjs';
import { acceptXcodeTerms } from '../../../contexts/toolchain/infrastructure/install/apple/xcode/accept-xcode-terms.mjs';
import { openXcode } from '../../../contexts/toolchain/infrastructure/install/apple/xcode/install-xcode.mjs';
import { createStoreWatch } from '../../../contexts/toolchain/infrastructure/install/apple/xcode/store-watch.mjs';
import { installNodeRuntime } from '../../../contexts/toolchain/infrastructure/node/download/node-install.mjs';
import { createToolUpdates } from '../../../contexts/prerequisites/application/updates/tool-updates.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { hasEnded } from '../../../shared/domain/sessions/states/session-states.mjs';
import { INSTALLABLE_TOOLS } from '../../../shared/domain/devices/installable-tools.mjs';
import { INSTALL_WAIT_MS, INSTALL_LIMIT_MS, LIMITS_MS, STORE_TOOLS } from './tool-installs.constants.mjs';

/** The tools the Runner installs. Each one runs apart from the others; only those that change the same thing take turns. */
export function createToolInstalls(core, { storeWatch = createStoreWatch, toolUpdates = createToolUpdates() } = {}) {
  const installations = new Map();
  const tell = (identity, event) => core.window.emit('doctor.install', { ...identity, ...event });
  // Xcode comes by the App Store, started from here or by the person there: its line follows it either way, and is read again when the App Store leaves it.
  const store = storeWatch({ tell: percent => { for (const id of STORE_TOOLS) tell({ id }, percent === null ? { status: 'installed' } : { status: 'started', step: 'store', percent }); } });
  /** What an agent gets back: the end of the install, or `started` when it is still running after the wait (ask again to keep waiting). */
  async function installOutcome(key, identity) {
    const { outcome } = installations.get(key);
    let timer;
    const done = await Promise.race([outcome, new Promise(resolve => { timer = setTimeout(resolve, INSTALL_WAIT_MS, { status: 'started' }); })]);
    clearTimeout(timer);
    return { ...identity, ...done };
  }
  const installers = {
    node: ({ version }, options) => installNodeRuntime(version, options),
    jdk: ({ version }, options) => installJdk(Number(version ?? 21), options),
    'android-cmdline-tools': (_payload, options) => updateCommandLineTools(options),
    'android-sdk': ({ acceptLicenses, apiLevel, buildTools }, options) => installAndroidSdk({ acceptLicenses, apiLevel, buildTools, ...options }),
    'android-emulator': ({ acceptLicenses, apiLevel }, options) => installAndroidEmulator({ acceptLicenses, apiLevel, ...options }),
    'android-studio': (_payload, options) => installAndroidStudio(options),
    cocoapods: ({ version }, options) => installCocoaPods({ version, ...options }),
    'ios-simulator-runtime': (_payload, options) => installIosSimulatorRuntime(options),
    git: (_payload, options) => process.platform === 'darwin' ? installGit(options) : installSystemPackage('git', options),
    unzip: (_payload, options) => installSystemPackage('unzip', options),
    'xcode-terms': (_payload, options) => acceptXcodeTerms({ acceptLicenses: true, ...options }),
    xcode: () => openXcode(),
    'xcode-open': () => openXcode(),
    'xcode-update': () => openXcode({ store: true }),
    'android-sdk-update': ({ acceptLicenses }, options) => updateSdkPackage('platform-tools', { acceptLicenses, ...options }),
    'android-emulator-update': ({ acceptLicenses }, options) => updateSdkPackage('emulator', { acceptLicenses, ...options }),
    'android-studio-update': (_payload, options) => installAndroidStudio({ ...options, update: true }),
  };

  /** The terms are the person's to accept: an agent gets there only with the code they granted in the window. */
  function assertLicenses(payload, by) {
    const xcode = INSTALLABLE_TOOLS[payload.id].licensed === 'xcode';
    if (by === 'agent') core.window.actionApprovals.require(xcode ? 'accept_xcode_terms' : 'accept_android_licenses', payload.confirm, { op: xcode ? 'accept_xcode_terms' : 'accept_licenses' });
    else if (payload.acceptLicenses !== true) throw new RunnerError(xcode ? 'XCODE_TERMS_NOT_ACCEPTED' : 'ANDROID_LICENSE_NOT_ACCEPTED');
  }
  const usesSdk = id => id.startsWith('android-') && !id.startsWith('android-studio');
  /** What has to end before this one starts: sdkmanager runs one at a time on the SDK, and what runs on Java waits for a Java that is arriving. */
  const ahead = id => [...installations.values()].filter(running => (usesSdk(id) && usesSdk(running.id)) || (INSTALLABLE_TOOLS[id].needsJava && running.id === 'jdk')).map(running => running.outcome);
  /** The device tool and the emulator are what an Android session runs on: they are not changed under it. */
  const assertFree = id => { if (['android-sdk-update', 'android-emulator-update'].includes(id)) requireCondition(core.sessions.coordinator.states().every(session => session.platform !== 'android' || hasEnded(session)), 'ANDROID_SESSION_RUNNING'); };

  /** Installs, waits for or cancels a tool: it runs in the background and its progress arrives as doctor.install events. */
  async function install(payload, by) {
    const { id, version } = payload, key = `${id}:${version ?? ''}`, identity = { id, ...(version ? { version } : {}) };
    requireCondition(Object.hasOwn(installers, id), 'COMMAND_INVALID');
    if (payload.action === 'cancel') {
      const running = installations.get(key);
      running?.controller.abort();
      return { ...identity, status: running ? 'cancelling' : 'not-running' };
    }
    // Asked again while it runs, by the person or the agent, it is the same install.
    if (installations.has(key)) return payload.wait ? installOutcome(key, identity) : { ...identity, status: 'started' };
    const needsLicenses = Boolean(INSTALLABLE_TOOLS[id].licensed);
    if (needsLicenses) assertLicenses(payload, by);
    assertFree(id);
    const controller = new AbortController();
    const emit = event => tell(identity, event);
    // Progress keeps status 'started'; step and byte counts (or percent) let the window show how far it is.
    const onProgress = ({ step, receivedBytes, totalBytes, percent, detail }) => emit({ status: 'started', step, receivedBytes, totalBytes, percent, detail });
    const before = ahead(id);
    const work = async () => {
      if (before.length) {
        onProgress({ step: 'queued' });
        await Promise.race([Promise.all(before), new Promise((_resolve, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }))]);
        assertFree(id);
      }
      return installers[id]({ ...payload, acceptLicenses: needsLicenses || payload.acceptLicenses === true }, { onProgress, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(LIMITS_MS[id] ?? INSTALL_LIMIT_MS)]) });
    };
    const outcome = work().then(
      done => ({ status: installStatus(done) }),
      error => ({ status: controller.signal.aborted ? 'cancelled' : 'failed', code: error.code ?? 'TOOLCHAIN_INSTALL_FAILED' }),
    ).then(done => { emit(done); if (STORE_TOOLS.includes(id)) store.follow(); return done; }).finally(() => installations.delete(key));
    installations.set(key, { id, controller, outcome });
    return payload.wait ? installOutcome(key, identity) : { ...identity, status: 'started' };
  }

  return { installations, install, installers, updates: options => { store.follow(); return toolUpdates.list(options); } };
}
