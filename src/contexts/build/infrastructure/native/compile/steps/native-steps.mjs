import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultNativeSteps } from '../../../../../../shared/domain/sessions/pipeline/pipeline.mjs';
import { gradleLauncher } from '../../projects/gradle-project.mjs';
import { DERIVED_DATA } from '../../projects/xcode-project.constants.mjs';

/**
 * Steps of a native build. The team's own commands (profile.steps) prepare the web bundle and
 * native project; without them the Runner uses the Capacitor default (build + `cap copy`, never
 * `cap sync`). The native compile is always the Runner's.
 */
export async function nativeSteps({ work, platform, profile = {}, physicalDevice = false, hostPlatform = process.platform }) {
  const steps = [];
  const declared = profile.steps?.length ? profile.steps : defaultNativeSteps(platform, JSON.parse(await readFile(path.join(work, 'package.json'), 'utf8')).scripts);
  steps.push(...declared.map(argv => ({ argv })));
  if (platform === 'android') {
    // Gradle's own cache keys tasks by content, so unchanged work is reused across session folders.
    // A warm daemon speeds the next build, but an idle one holds gigabytes of memory: it exits after 10 minutes.
    steps.push({ argv: [...gradleLauncher(hostPlatform), '-p', 'android', '--console=plain', '--build-cache', '--parallel', '-Dorg.gradle.daemon.idletimeout=600000'], gradle: true });
  } else {
    steps.push({ podInstall: true });
    steps.push({ argv: ['xcodebuild', '-scheme', profile.scheme ?? 'App', '-configuration', 'Debug', '-sdk', physicalDevice ? 'iphoneos' : 'iphonesimulator',
      '-destination', physicalDevice ? 'generic/platform=iOS' : 'generic/platform=iOS Simulator', '-derivedDataPath', DERIVED_DATA,
      // A generic Simulator destination otherwise compiles every architecture, doubling the build.
      // The Simulator signs ad hoc ("Sign to Run Locally", no team or profile), as Xcode does: unsigned, the app loses its entitlements and the Keychain fails with -34018.
      ...(physicalDevice ? ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration'] : ['CODE_SIGN_IDENTITY=-', 'ONLY_ACTIVE_ARCH=YES']),
      'build'], xcode: true });
  }
  return steps;
}
