import { installAndroidEmulator } from '../../../contexts/toolchain/infrastructure/install/android/install-android-emulator.mjs';
import { installAndroidSdk, updateAndroidSdk, updateCommandLineTools } from '../../../contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { installAndroidStudio } from '../../../contexts/toolchain/infrastructure/install/android/install-android-studio.mjs';
import { installStatus } from '../../../contexts/toolchain/infrastructure/install/common/archive/install-archive.mjs';
import { installCocoaPods } from '../../../contexts/toolchain/infrastructure/install/apple/cocoapods/install-cocoapods.mjs';
import { installGit } from '../../../contexts/toolchain/infrastructure/install/common/git/install-git.mjs';
import { installIosSimulatorRuntime } from '../../../contexts/toolchain/infrastructure/install/apple/simulator/install-ios-simulator.mjs';
import { installJdk } from '../../../contexts/toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { installSystemPackage } from '../../../contexts/toolchain/infrastructure/install/common/package/install-system-package.mjs';
import { openXcode } from '../../../contexts/toolchain/infrastructure/install/apple/xcode/install-xcode.mjs';
import { installNodeRuntime } from '../../../contexts/toolchain/infrastructure/node/download/node-install.mjs';
import { createToolUpdates } from '../../../contexts/prerequisites/application/updates/tool-updates.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { hasEnded } from '../../../shared/domain/sessions/states/session-states.mjs';
import { INSTALLABLE_TOOLS } from '../../../shared/domain/devices/installable-tools.mjs';
import { INSTALL_WAIT_MS, INSTALL_LIMIT_MS, LIMITS_MS } from './tool-installs.constants.mjs';

/** The tools the Runner installs, one at a time. */
export function createToolInstalls(core) {
  const installations = new Map();
  const updates = createToolUpdates();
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
    xcode: () => openXcode(),
    'xcode-open': () => openXcode(),
    'xcode-update': () => openXcode({ store: true }),
    'android-sdk-update': ({ acceptLicenses }, options) => updateAndroidSdk({ acceptLicenses, ...options }),
    'android-studio-update': (_payload, options) => installAndroidStudio({ ...options, update: true }),
  };

  /** The Android terms are the person's to accept: an agent gets there only with the code they granted in the window. */
  function assertLicenses(payload, by) {
    if (by === 'agent') core.window.actionApprovals.require('accept_android_licenses', payload.confirm, { op: 'accept_licenses' });
    else if (payload.acceptLicenses !== true) throw new RunnerError('ANDROID_LICENSE_NOT_ACCEPTED');
  }
  /** One install of the same thing at a time, and one sdkmanager at a time on the managed SDK (Android Studio does not touch it). */
  const usesSdk = id => id.startsWith('android-') && !id.startsWith('android-studio');
  const isBusy = (id, key) => installations.has(key) || (usesSdk(id) && [...installations.keys()].some(running => usesSdk(running.split(':')[0])));

  /** Installs, waits for or cancels a tool: it runs in the background and its progress arrives as doctor.install events. */
  async function install(payload, by) {
    const { id, version } = payload, key = `${id}:${version ?? ''}`, identity = { id, ...(version ? { version } : {}) };
    requireCondition(Object.hasOwn(installers, id), 'COMMAND_INVALID');
    if (payload.action === 'cancel') {
      const running = installations.get(key);
      running?.controller.abort();
      return { ...identity, status: running ? 'cancelling' : 'not-running' };
    }
    if (payload.wait && installations.has(key)) return installOutcome(key, identity);
    const needsLicenses = Boolean(INSTALLABLE_TOOLS[id].licensed);
    if (needsLicenses) assertLicenses(payload, by);
    requireCondition(!isBusy(id, key), 'RUNNER_BUSY');
    // The device tool and the emulator are what an Android session runs on: they are not changed under it.
    if (id === 'android-sdk-update') requireCondition(core.sessions.coordinator.states().every(session => session.platform !== 'android' || hasEnded(session)), 'ANDROID_SESSION_RUNNING');
    const controller = new AbortController();
    const emit = event => core.window.emit('doctor.install', { ...identity, ...event });
    // Progress keeps status 'started'; step and byte counts (or percent) let the window show how far it is.
    const onProgress = ({ step, receivedBytes, totalBytes, percent, detail }) => emit({ status: 'started', step, receivedBytes, totalBytes, percent, detail });
    const outcome = installers[id]({ ...payload, acceptLicenses: needsLicenses || payload.acceptLicenses === true }, { onProgress, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(LIMITS_MS[id] ?? INSTALL_LIMIT_MS)]) }).then(
      done => ({ status: installStatus(done) }),
      error => ({ status: controller.signal.aborted ? 'cancelled' : 'failed', code: error.code ?? 'TOOLCHAIN_INSTALL_FAILED' }),
    ).then(done => { updates.forget(); emit(done); return done; }).finally(() => installations.delete(key));
    installations.set(key, { controller, outcome });
    return payload.wait ? installOutcome(key, identity) : { ...identity, status: 'started' };
  }

  return { installations, install, installers, updates: updates.list };
}
