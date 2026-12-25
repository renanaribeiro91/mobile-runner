import { rm } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from '../../../../../shared/process/execution/child.mjs';
import { createIdleDeadline } from '../../../../../shared/process/execution/idle-deadline.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../../../shared/process/execution/idle-deadline.constants.mjs';
import { killTree } from '../../../../../shared/process/termination/kill-tree.mjs';
import { spawnTarget } from '../../../../../shared/process/execution/resolve-binary.mjs';
import { installedJdk } from '../../../../toolchain/infrastructure/java/jdk.mjs';
import { installMissingJdk } from '../../../../toolchain/infrastructure/install/common/install-jdk.mjs';
import { findSdkManager } from '../../../../toolchain/infrastructure/android/sdkmanager.mjs';
import { JDK_MAJORS } from '../../../../toolchain/infrastructure/environment/toolchains.constants.mjs';
import { gradleLauncher } from '../projects/gradle-project.mjs';
import { pathKeyOf } from './native-env.mjs';
import { recoverPodDownload } from './pod-download.mjs';
import { xcodeContainer } from '../projects/xcode-project.mjs';
import { DERIVED_DATA } from '../projects/xcode-project.constants.mjs';
import { SDKMANAGER_IDLE_MS } from './native-repair.constants.mjs';

const defaultInstallTools = async options => (await import('../../../../toolchain/infrastructure/install/android/install-android-sdk.mjs')).installCommandLineTools(options);

/** One sdkmanager run with the answers its prompts need ("y"); its exit code, or 1 when it could not start. */
function runSdkmanager(sdkmanager, args, { childEnv, hostPlatform, signal }) {
  return new Promise(resolve => {
    const target = spawnTarget(sdkmanager, args, { env: childEnv });
    const child = spawn(target.file, target.args, { ...target.options, env: childEnv, shell: false, detached: hostPlatform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    const kill = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    const idle = createIdleDeadline(SDKMANAGER_IDLE_MS, kill, { ceilingMs: LONG_OPERATION_CEILING_MS, onCeiling: kill });
    signal?.addEventListener('abort', kill, { once: true });
    if (signal?.aborted) kill();
    for (const stream of [child.stdout, child.stderr]) stream.on('data', () => idle.touch());
    const finish = result => { idle.clear(); signal?.removeEventListener('abort', kill); resolve(result); };
    child.stdin.on('error', () => {});
    child.stdin.end('y\n'.repeat(32)); child.once('error', () => finish(1)); child.once('close', finish);
  });
}

const podDirectory = async work => path.join(work, path.dirname((await xcodeContainer(work)).path));

const podInstall = command => async (_detected, { work, execute }) =>
  (await execute(command, await podDirectory(work))).code === 0 ? { action: command.join(' ') } : null;

async function redoPod(detected, { work, execute }) {
  const podsRoot = path.join(await podDirectory(work), 'Pods'), target = path.resolve(podsRoot, detected.pod);
  if (!/^[\w.-]+$/.test(detected.pod) || path.dirname(target) !== podsRoot) return null;
  await rm(target, { recursive: true, force: true });
  return (await execute(['pod', 'install'], path.dirname(podsRoot))).code === 0 ? { action: `Pod ${detected.pod} refeito (pod install)` } : null;
}

async function finishPodDownload(detected, { work, childEnv }) {
  if (!detected.url) return { action: `download de ${detected.pod} repetido` };
  const saved = await recoverPodDownload({ ...detected, directory: path.join(work, '.runner-pod-download'), env: childEnv });
  return saved ? { action: `o download de ${detected.pod} parou no servidor e foi retomado até completar` } : null;
}

async function dropDerivedData(_detected, { work }) {
  await rm(path.join(work, DERIVED_DATA), { recursive: true, force: true });
  return { action: `rm ${DERIVED_DATA} (sessão)` };
}

/** Never `cap sync`. */
const copyWebAssets = async (_detected, { work, platform, execute }) =>
  (await execute(['npx', 'cap', 'copy', platform], work)).code === 0 ? { action: `npx cap copy ${platform}` } : null;

async function cleanGradle(_detected, { work, argv, execute, hostPlatform }) {
  await execute([...gradleLauncher(hostPlatform), '-p', 'android', '--stop'], work);
  return { action: 'gradlew --stop; clean', argv: [...argv.slice(0, -1), 'clean', argv.at(-1)] };
}

async function switchJdk(detected, { childEnv }) {
  const home = await installedJdk(detected.javaMajor) ?? (JDK_MAJORS.includes(detected.javaMajor) ? await installMissingJdk(detected.javaMajor) : null);
  if (!home) return null;
  const key = pathKeyOf(childEnv);
  childEnv.JAVA_HOME = home; childEnv[key] = [path.join(home, 'bin'), childEnv[key]].join(path.delimiter);
  return { action: `JAVA_HOME=JDK ${detected.javaMajor} instalado` };
}

/** Only what the project's Gradle reported: its packages, or the license prompt for its components and then the packages it listed. */
async function installSdkPackages(detected, { childEnv, signal, hostPlatform, installTools }) {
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

const REPAIRS = new Map([
  ['pods-out-of-sync', podInstall(['pod', 'install'])],
  ['pods-specs-outdated', podInstall(['pod', 'install', '--repo-update'])],
  ['pods-incomplete', redoPod],
  ['pods-download', finishPodDownload],
  ['derived-data-stale', dropDerivedData],
  ['web-assets-stale', copyWebAssets],
  ['gradle-cache-corrupt', cleanGradle],
  ['jdk-incompatible', switchJdk],
  ['sdk-licenses', installSdkPackages],
  ['sdk-packages', installSdkPackages],
]);

/** Idempotent repair for one detected cause, confined to the session workspace or the tool's own user location; null when impossible. */
export async function repairNativeCause(detected, { hostPlatform = process.platform, installTools = defaultInstallTools, ...context }) {
  return await REPAIRS.get(detected.cause)?.(detected, { ...context, hostPlatform, installTools }) ?? null;
}
