import { execFile } from '../../../../shared/process/child.mjs';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors.mjs';
import { platformOfFile } from '../../../installs/domain/install-compat.mjs';
import { resolveBinary } from '../../../../shared/process/resolve-binary.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android-sdk.mjs';

const exec = promisify(execFile);
const tool = async (name, args, input) => {
  const running = exec(await resolveBinary(name), args, { timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
  if (input !== undefined) running.child.stdin.end(input);
  return (await running).stdout;
};

/** The version the APK declares, from `aapt2 dump badging`. @param {string} badging */
export const versionNameOf = badging => /versionName='([^']+)'/.exec(badging)?.[1] ?? null;

/** The name the app shows under its icon, from `aapt2 dump badging`. @param {string} badging */
export const labelOf = badging => /application-label:'(.*?)'(?:\s|$)/m.exec(badging)?.[1] ?? null;

async function androidInfo(file) {
  const aapt2 = await androidTool('aapt2');
  const badging = (await exec(aapt2, ['dump', 'badging', file], { timeout: 60000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  const listing = await tool('unzip', ['-Z1', file]).catch(() => '');
  const abis = [...new Set([...listing.matchAll(/^lib\/([^/]+)\//gm)].map(match => match[1]))];
  return { kind: 'apk', name: labelOf(badging), appId: /package: name='([^']+)'/.exec(badging)?.[1] ?? null, version: versionNameOf(badging), minSdk: Number(/minSdkVersion:'(\d+)'/.exec(badging)?.[1]) || null, abis };
}

const plist = async (file, key) => (await tool('plutil', ['-extract', key, 'raw', '-o', '-', file]).catch(() => '')).trim() || null;

async function bundleInfo(directory, kind) {
  const info = path.join(directory, 'Info.plist');
  const platforms = await tool('plutil', ['-extract', 'CFBundleSupportedPlatforms', 'json', '-o', '-', info]).then(JSON.parse, () => null);
  const profile = await tool('security', ['cms', '-D', '-i', path.join(directory, 'embedded.mobileprovision')]).catch(() => null);
  // An enterprise or store profile lists no devices: then nothing is known about them, and the install is tried.
  const devices = profile ? await tool('plutil', ['-extract', 'ProvisionedDevices', 'json', '-o', '-', '-'], profile).then(JSON.parse, () => null) : null;
  return { kind, name: await plist(info, 'CFBundleDisplayName') ?? await plist(info, 'CFBundleName'), appId: await plist(info, 'CFBundleIdentifier'), version: await plist(info, 'CFBundleShortVersionString'), minOs: await plist(info, 'MinimumOSVersion'),
    simulatorBuild: Array.isArray(platforms) ? platforms.includes('iPhoneSimulator') : null, provisionedDevices: devices };
}

/**
 * Reads an installable file the way the system will: its platform, id, minimum system, architectures (Android) and, for an iPhone app, whether it is a Simulator
 * build and which devices its profile allows. Anything that cannot be read is left out, not guessed.
 */
export async function readInstallable(file) {
  requireCondition(typeof file === 'string' && path.isAbsolute(file), 'INSTALL_FILE_UNREADABLE');
  const extension = path.extname(file).toLowerCase();
  requireCondition(platformOfFile(extension), 'INSTALL_FILE_UNSUPPORTED');
  const info = await stat(file).catch(() => null);
  requireCondition(info && (extension === '.app' ? info.isDirectory() : info.isFile()), 'INSTALL_FILE_UNREADABLE');
  try {
    if (extension === '.apk') return await androidInfo(file);
    if (extension === '.app') return await bundleInfo(file, 'app');
    const unpacked = await mkdtemp(path.join(os.tmpdir(), 'mobile-runner-ipa-'));
    try {
      await tool('unzip', ['-q', '-o', file, 'Payload/*.app/Info.plist', 'Payload/*.app/embedded.mobileprovision', '-d', unpacked]).catch(() => {});
      const [bundle] = (await readdir(path.join(unpacked, 'Payload')).catch(() => [])).filter(name => name.endsWith('.app'));
      requireCondition(bundle, 'INSTALL_FILE_UNREADABLE');
      return await bundleInfo(path.join(unpacked, 'Payload', bundle), 'ipa');
    } finally { await rm(unpacked, { recursive: true, force: true }); }
  } catch (error) {
    throw error instanceof RunnerError ? error : new RunnerError('INSTALL_FILE_UNREADABLE');
  }
}
