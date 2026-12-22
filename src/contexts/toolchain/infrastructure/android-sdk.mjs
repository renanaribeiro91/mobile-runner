import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { execFile } from '../../../shared/process/child.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { managedAndroidSdk } from './toolchains.mjs';

const exec = promisify(execFile);

export function androidSdkPath(env = process.env, platform = process.platform) {
  const standard = platform === 'darwin' ? path.join(homedir(), 'Library/Android/sdk')
    : platform === 'win32' ? path.join(env.LOCALAPPDATA ?? homedir(), 'Android/Sdk') : path.join(homedir(), 'Android/Sdk');
  // The SDK the Runner installed is the fallback when the user has none of their own.
  const runnerOnly = !existsSync(path.join(standard, 'platform-tools')) && existsSync(path.join(managedAndroidSdk, 'platform-tools'));
  // A variable that points at a folder that is not there (a stale profile) must not hide the SDK that is.
  return [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].find(dir => dir && existsSync(dir)) ?? (runnerOnly ? managedAndroidSdk : standard);
}

/** Every SDK a virtual device may live in: the one the Runner builds with first, then the one it installs emulators into. */
export const androidSdks = (env = process.env) => [...new Set([androidSdkPath(env), managedAndroidSdk])];

export async function androidTool(name, env = process.env, sdk = androidSdkPath(env)) {
  if (name === 'aapt2') {
    // Newest installed build-tools carries the aapt2 that can read current APKs.
    const versions = (await readdir(path.join(sdk, 'build-tools')).catch(() => []))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      try { return await resolveBinary('aapt2', { extraDirs: [path.join(sdk, 'build-tools', version)], env: { PATH: '' } }); } catch { /* next */ }
    }
    throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'aapt2' });
  }
  const dir = name === 'emulator' ? 'emulator' : 'platform-tools';
  try { return await resolveBinary(name, { extraDirs: [path.join(sdk, dir)], env }); }
  catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: name }); }
}

export async function hostAvdArchitecture({ platform = process.platform, arch = process.arch, ask = async (/** @type {string[]} */ args) => (await exec(await resolveBinary('sysctl'), args, { timeout: 30000 })).stdout } = {}) {
  if (platform !== 'darwin') return arch;
  // Node may run through Rosetta while the Android emulator runs on Apple Silicon.
  const hardware = await ask(['-n', 'hw.optional.arm64']).then(text => text.trim(), () => null);
  if (hardware === '1') return 'arm64';
  if (hardware === '0') return 'x64';
  // sysctl did not answer (Intel Macs before this key existed answer with an error): the chip's own name says it, and only then the architecture Node runs as.
  const chip = await ask(['-n', 'machdep.cpu.brand_string']).then(text => text.trim(), () => '');
  return chip ? (/^Apple\b/.test(chip) ? 'arm64' : 'x64') : arch;
}

/** The name of the virtual device the Runner creates for an Android version; only names of this form are the Runner's to remove. */
export const runnerAvdName = apiLevel => `mobile-runner-${apiLevel}`;
