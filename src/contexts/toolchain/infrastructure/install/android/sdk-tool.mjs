import path from 'node:path';
import { javaProxyOptions } from '../../../../../shared/network/system-proxy.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { javaTrustOptions } from '../../java/java-truststore.mjs';
import { runInstaller } from '../common/installer/watched-installer.mjs';
import { ANDROID_HOMES } from './install-android-sdk.constants.mjs';

/** Where the person keeps the Android settings and virtual devices, when it is not the default folder: every Android tool has to look in the same place. @param {NodeJS.ProcessEnv} source */
export const androidHomes = source => Object.fromEntries(ANDROID_HOMES.filter(name => source[name]).map(name => [name, source[name]]));

/** The minimal environment of an Android command-line tool. */
export function sdkToolEnv({ sdk, javaHome, platform = process.platform, source = process.env, trust = '' }) {
  return { ...windowsChildEnv(platform, source), PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${source.PATH ?? ''}`, JAVA_HOME: javaHome, ANDROID_SDK_ROOT: sdk, ...androidHomes(source), HOME: source.HOME ?? '', LANG: 'en_US.UTF-8',
    JAVA_TOOL_OPTIONS: [source.JAVA_TOOL_OPTIONS, javaProxyOptions(source), trust].filter(Boolean).join(' ') };
}

/** Runs an Android command-line tool with the user's explicit license acceptance. */
export async function runSdkTool(binary, args, { sdk, javaHome, ...rest }) {
  return runInstaller(binary, args, { env: sdkToolEnv({ sdk, javaHome, trust: await javaTrustOptions({ javaHome }) }), watch: rest.step === 'licenses' ? undefined : ['.sdk', '.downloadIntermediates'].map(name => path.join(sdk, name)), activity: [path.join(sdk, '.temp')], ...rest });
}

export const sdkTool = (sdk, name, platform = process.platform) => path.join(sdk, 'cmdline-tools/latest/bin', platform === 'win32' ? `${name}.bat` : name);
