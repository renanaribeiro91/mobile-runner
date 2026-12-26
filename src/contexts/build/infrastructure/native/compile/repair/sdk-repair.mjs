// The Android SDK side of the native repairs: what Gradle reported missing is installed by the SDK's own sdkmanager.
import { spawn } from '../../../../../../shared/process/execution/child/child.mjs';
import { createIdleDeadline } from '../../../../../../shared/process/execution/idle/idle-deadline.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../../../../shared/process/execution/idle/idle-deadline.constants.mjs';
import { spawnTarget } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { findSdkManager } from '../../../../../toolchain/infrastructure/android/sdkmanager.mjs';
import { SDKMANAGER_IDLE_MS } from './native-repair.constants.mjs';
import { killOnAbort } from '../../../../../../shared/process/termination/kill-on-abort.mjs';

export const defaultInstallTools = async options => (await import('../../../../../toolchain/infrastructure/install/android/install-android-sdk.mjs')).installCommandLineTools(options);

/** One sdkmanager run with the answers its prompts need ("y"); its exit code, or 1 when it could not start. */
function runSdkmanager(sdkmanager, args, { childEnv, hostPlatform, signal }) {
  return new Promise(resolve => {
    const target = spawnTarget(sdkmanager, args, { env: childEnv });
    const child = spawn(target.file, target.args, { ...target.options, env: childEnv, shell: false, detached: hostPlatform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    const { kill, release } = killOnAbort(child, signal);
    const idle = createIdleDeadline(SDKMANAGER_IDLE_MS, kill, { ceilingMs: LONG_OPERATION_CEILING_MS, onCeiling: kill });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', () => idle.touch());
    const finish = result => { idle.clear(); release(); resolve(result); };
    child.stdin.on('error', () => {});
    child.stdin.end('y\n'.repeat(32)); child.once('error', () => finish(1)); child.once('close', finish);
  });
}

/** Only what the project's Gradle reported: its packages, or the license prompt for its components and then the packages it listed. */
export async function installSdkPackages(detected, { childEnv, signal, hostPlatform, installTools }) {
  const runs = detected.cause === 'sdk-packages' ? [detected.packages] : [['--licenses'], ...(detected.packages?.length ? [detected.packages] : [])];
  if (runs.some(args => !args.length || args.some(item => item !== '--licenses' && !/^[a-z-]+(?:;[\w.-]+)?$/.test(item)))) return null;
  const sdk = childEnv.ANDROID_HOME;
  let manager = await findSdkManager(sdk, hostPlatform);
  let installed = false;
  // The Android Studio SDK often has no Command-line Tools (or only an old one): they are added to that SDK, and nothing else of it changes.
  if (!manager || manager.legacy) {
    const placed = await installTools({ sdk, signal, platform: hostPlatform }).catch(() => null);
    if (placed) { manager = { file: placed, legacy: false }; installed = true; }
  }
  if (!manager) return null;
  for (const args of runs) if (await runSdkmanager(manager.file, args, { childEnv, hostPlatform, signal }) !== 0) return null;
  return { action: `${installed ? 'Command-line Tools instalado no Android SDK; ' : ''}sdkmanager ${runs.map(args => args.join(' ')).join(' e ')}` };
}
