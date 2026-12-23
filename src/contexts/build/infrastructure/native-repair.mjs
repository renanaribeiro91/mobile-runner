import { rm } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from '../../../shared/process/child.mjs';
import { LONG_OPERATION_CEILING_MS, createIdleDeadline } from '../../../shared/process/idle-deadline.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { spawnTarget } from '../../../shared/process/resolve-binary.mjs';
import { installedJdk } from '../../toolchain/infrastructure/jdk.mjs';
import { findSdkManager } from '../../toolchain/infrastructure/sdkmanager.mjs';
import { gradleLauncher } from './gradle-project.mjs';
import { pathKeyOf } from './native-env.mjs';
import { recoverPodDownload } from './pod-download.mjs';
import { DERIVED_DATA, xcodeContainer } from './xcode-project.mjs';

const defaultInstallTools = async options => (await import('../../toolchain/infrastructure/install/install-android-sdk.mjs')).installCommandLineTools(options);

/** A package download or license prompt that prints nothing for this long is stuck. */
const SDKMANAGER_IDLE_MS = 10 * 60 * 1000;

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

/** Idempotent repair for one detected cause, confined to the session workspace or the tool's own user location; null when impossible. */
export async function repairNativeCause(detected, { work, platform, argv, execute, childEnv, signal, hostPlatform = process.platform, installTools = defaultInstallTools }) {
  const podDirectory = async () => path.join(work, path.dirname((await xcodeContainer(work)).path));
  switch (detected.cause) {
    case 'pods-out-of-sync':
    case 'pods-specs-outdated': {
      const command = detected.cause === 'pods-out-of-sync' ? ['pod', 'install'] : ['pod', 'install', '--repo-update'];
      return (await execute(command, await podDirectory())).code === 0 ? { action: command.join(' ') } : null;
    }
    case 'pods-incomplete': {
      const podsRoot = path.join(await podDirectory(), 'Pods'), target = path.resolve(podsRoot, detected.pod);
      if (!/^[\w.-]+$/.test(detected.pod) || path.dirname(target) !== podsRoot) return null;
      await rm(target, { recursive: true, force: true });
      return (await execute(['pod', 'install'], path.dirname(podsRoot))).code === 0 ? { action: `Pod ${detected.pod} refeito (pod install)` } : null;
    }
    case 'pods-download': {
      if (!detected.url) return { action: `download de ${detected.pod} repetido` };
      const saved = await recoverPodDownload({ ...detected, directory: path.join(work, '.runner-pod-download'), env: childEnv });
      return saved ? { action: `o download de ${detected.pod} parou no servidor e foi retomado até completar` } : null;
    }
    case 'derived-data-stale':
      await rm(path.join(work, DERIVED_DATA), { recursive: true, force: true });
      return { action: `rm ${DERIVED_DATA} (sessão)` };
    case 'web-assets-stale': // never `cap sync`
      return (await execute(['npx', 'cap', 'copy', platform], work)).code === 0 ? { action: `npx cap copy ${platform}` } : null;
    case 'gradle-cache-corrupt':
      await execute([...gradleLauncher(hostPlatform), '-p', 'android', '--stop'], work);
      return { action: 'gradlew --stop; clean', argv: [...argv.slice(0, -1), 'clean', argv.at(-1)] };
    case 'jdk-incompatible': {
      const home = await installedJdk(detected.javaMajor);
      if (!home) return null;
      const key = pathKeyOf(childEnv);
      childEnv.JAVA_HOME = home; childEnv[key] = [path.join(home, 'bin'), childEnv[key]].join(path.delimiter);
      return { action: `JAVA_HOME=JDK ${detected.javaMajor} instalado` };
    }
    case 'sdk-licenses':
    case 'sdk-packages': {
      // Only what the project's Gradle reported: its packages, or the license prompt for its components and then the packages it listed.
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
    default: return null;
  }
}
