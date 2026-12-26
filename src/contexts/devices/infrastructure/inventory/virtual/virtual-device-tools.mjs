import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary, spawnTarget } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { javaTrustOptions } from '../../../../toolchain/infrastructure/java/java-truststore.mjs';
import { avdRunning } from '../../android/emulator/avd.mjs';
import { androidSdks, androidTool, hostAvdArchitecture } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidAbi } from '../../../../toolchain/infrastructure/install/android/install-android-emulator.mjs';
import { sdkJavaHome } from '../../../../toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { sdkTool, sdkToolEnv } from '../../../../toolchain/infrastructure/install/android/sdk-tool.mjs';
import { IMAGE_TAGS } from './virtual-devices.constants.mjs';

const run = async (file, args, options = {}) => (await exec(file, args, { timeout: 60000, maxBuffer: 16 * 1024 * 1024, ...options })).stdout;

/** The Android system images installed in an SDK: one folder with a `package.xml` per package, named like the packages sdkmanager lists. */
export async function installedSystemImages(sdk, abi, { list = readdir, exists = existsSync } = {}) {
  const root = path.join(sdk, 'system-images');
  const found = [];
  for (const level of await list(root).catch(() => [])) {
    for (const tag of IMAGE_TAGS) if (exists(path.join(root, level, tag, abi, 'package.xml'))) found.push(`system-images;${level};${tag};${abi}`);
  }
  return found;
}

/** The programs the choices and the creation go through; a test replaces them. */
export const realTools = {
  sdks: () => androidSdks(),
  abi: async () => androidAbi(await hostAvdArchitecture()),
  images: installedSystemImages,
  hasTool: (sdk, name) => existsSync(name === 'emulator' ? path.join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator') : sdkTool(sdk, name)),
  // avdmanager answers its one question ("custom hardware profile?") from `input`, and needs the Java the Runner resolves.
  async avdmanager(sdk, args, input) {
    const javaHome = await sdkJavaHome();
    const env = sdkToolEnv({ sdk, javaHome, trust: await javaTrustOptions({ javaHome }) });
    const target = spawnTarget(sdkTool(sdk, 'avdmanager'), args, { env });
    const pending = exec(target.file, target.args, { ...target.options, env, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
    pending.child.stdin?.on('error', () => {});
    pending.child.stdin?.end(input ?? '');
    return (await pending).stdout;
  },
  async avdNames(sdk) {
    return (await run(await androidTool('emulator', process.env, sdk), ['-list-avds'])).split(/\r?\n/).map(line => line.trim()).filter(name => /^[A-Za-z0-9._-]+$/.test(name));
  },
  avdRunning,
  async simctl(args) { return run(await resolveBinary('xcrun'), ['simctl', ...args], { timeout: 120000 }); },
  async profile(bundlePath) {
    const file = path.join(bundlePath, 'Contents/Resources/profile.plist');
    return JSON.parse(await run(await resolveBinary('plutil', { extraDirs: ['/usr/bin'] }), ['-convert', 'json', '-o', '-', file], { timeout: 10000 }));
  },
};
