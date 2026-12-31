import { rm } from 'node:fs/promises';
import path from 'node:path';
import { installedJdk } from '../../../../../toolchain/infrastructure/java/jdk.mjs';
import { installMissingJdk } from '../../../../../toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { JDK_MAJORS } from '../../../../../toolchain/infrastructure/environment/tools/toolchains.constants.mjs';
import { gradleLauncher } from '../../projects/gradle-project.mjs';
import { pathKeyOf } from '../build/native-env.mjs';
import { recoverPodDownload } from './pod-download.mjs';
import { xcodeContainer } from '../../projects/xcode-project.mjs';
import { DERIVED_DATA } from '../../projects/xcode-project.constants.mjs';
import { defaultInstallTools, installSdkPackages } from './sdk-repair.mjs';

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
  if (!detected.url) return { action: detected.pod ? `download de ${detected.pod} repetido` : 'lista de pods pedida de novo ao site do CocoaPods' };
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

const REPAIRS = new Map([
  ['pods-out-of-sync', podInstall(['pod', 'install'])],
  ['pods-specs-outdated', podInstall(['pod', 'install', '--repo-update'])],
  ['pods-incomplete', redoPod],
  ['pods-download', finishPodDownload],
  ['derived-data-stale', dropDerivedData],
  ['interrupted', async () => ({ action: 'o computador, muito ocupado, interrompeu um script do projeto' })],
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
