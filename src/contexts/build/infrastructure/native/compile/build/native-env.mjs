import path from 'node:path';
import { javaProxyOptions } from '../../../../../../shared/network/system-proxy.mjs';
import { androidSdkPath } from '../../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { GUI_PATH_DIRS } from '../../../../../toolchain/infrastructure/environment/tools/tool-search.mjs';

/** The name an environment gives its search path: Windows spells it `Path`, and writing `PATH` beside it would hide the system's. */
export const pathKeyOf = env => Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH';

// Native toolchains read the user's own configuration (~/.gradle, CocoaPods, Xcode), like the team does.
export function nativeEnv({ nodePath, env = {}, source = process.env }) {
  const sdk = androidSdkPath({ ...source, ...env });
  const base = Object.fromEntries(Object.entries(source).filter(([key]) =>
    !/^(ELECTRON_|NODE_OPTIONS$|NODE_PATH$|MR_|(?:npm|yarn|pnpm)_)/i.test(key)));
  // Gradle's JVM ignores HTTPS_PROXY; hand it the same proxy unless the user already set one.
  const pathKey = pathKeyOf(base);
  const javaProxy = /proxyHost/.test(base.JAVA_TOOL_OPTIONS ?? '') ? '' : javaProxyOptions(base);
  return {
    ...base, ...(javaProxy ? { JAVA_TOOL_OPTIONS: [base.JAVA_TOOL_OPTIONS, javaProxy].filter(Boolean).join(' ') } : {}),
    LANG: base.LANG ?? 'en_US.UTF-8', CI: 'true', NG_CLI_ANALYTICS: 'false',
    [pathKey]: [path.dirname(nodePath), path.join(sdk, 'platform-tools'), base[pathKey] ?? '', ...GUI_PATH_DIRS].join(path.delimiter),
    ...env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk,
  };
}

/** The build tools run as in the person's terminal, which sets no CI: a project that reads it (signing, services, flavors) must not change behavior under the Runner. Its own steps keep it. */
export const withoutCi = (env, given) => { if (given) return env; const { CI, ...rest } = env; return rest; };

/** Points a build environment at another SDK: its variables and the platform-tools folder on the path. */
export function pointAtSdk(env, sdk) {
  const pathKey = pathKeyOf(env);
  const old = path.join(env.ANDROID_HOME, 'platform-tools');
  env[pathKey] = [path.join(sdk, 'platform-tools'), ...(env[pathKey] ?? '').split(path.delimiter).filter(dir => dir !== old)].join(path.delimiter);
  env.ANDROID_HOME = sdk; env.ANDROID_SDK_ROOT = sdk;
}
