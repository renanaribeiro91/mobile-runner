// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { dataDir } from '../../../shared/files/paths.mjs';

export const JDK_MAJORS = [21, 17, 11];

/** Used when the project's package.json declares no packageManager. npm is the one bundled with the project's Node. */
export const PACKAGE_MANAGER_VERSIONS = { yarn: '1.22.22', pnpm: '10.34.9' };

/** Toolchains the Runner installs for the user live here, inside dataDir; nothing touches the shell profile. */
export const toolchainRoot = path.join(dataDir, 'toolchains');
export const managedAndroidSdk = path.join(toolchainRoot, 'android-sdk');
export const managedXcbeautifyDir = path.join(toolchainRoot, 'xcbeautify');
export const managedCocoaPodsDir = path.join(toolchainRoot, 'cocoapods');
/** WebDriverAgent: the pinned source and, beside it, one build per Xcode (see `wda-manager.mjs`). */
export const managedWdaDir = path.join(toolchainRoot, 'wda');
export const managedJdkDir = (/** @type {number} */ major, base = toolchainRoot) => path.join(base, `jdk-${major}`);
/** macOS JDK archives keep the runtime under Contents/Home. */
export const managedJdkHome = (/** @type {number} */ major, platform = process.platform, base = toolchainRoot) => platform === 'darwin' ? path.join(managedJdkDir(major, base), 'Contents/Home') : managedJdkDir(major, base);
export const javaBinary = (/** @type {string} */ home, platform = process.platform) => path.join(home, 'bin', platform === 'win32' ? 'java.exe' : 'java');

/** Where programs installed by the Runner live; searched after the user's own PATH. */
export const managedBinDirs = [path.join(managedCocoaPodsDir, 'bin'), ...JDK_MAJORS.map(major => path.join(managedJdkHome(major), 'bin'))];

/** An app opened from the Dock has a minimal PATH: Homebrew and IT installers put their tools here. */
export const GUI_PATH_DIRS = process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin'];

/** The folders Windows installers use for Git, Node, Java and the Android tools: found even when the app was opened before they were installed. */
export function windowsToolDirs(env = process.env, platform = process.platform, list = (/** @type {string} */ folder) => { try { return readdirSync(folder); } catch { return []; } }) {
  if (platform !== 'win32') return [];
  const programs = [env.ProgramFiles ?? 'C:\\Program Files', env['ProgramFiles(x86)']].filter(Boolean);
  const adoptium = programs.flatMap(base => list(path.join(base, 'Eclipse Adoptium')).filter(name => /^jdk-/i.test(name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map(name => path.join(base, 'Eclipse Adoptium', name, 'bin')));
  return [...programs.map(base => path.join(base, 'Git', 'cmd')), ...programs.map(base => path.join(base, 'nodejs')), ...adoptium,
    path.join(env.LOCALAPPDATA ?? path.join(env.USERPROFILE ?? '', 'AppData', 'Local'), 'Android', 'Sdk', 'platform-tools')];
}

/** The PATH entries Windows keeps in the registry (machine and user), `%VAR%` expanded: what a program opened after an install would see. @param {string} output `reg query` text */
export function registryPathDirs(output, env = process.env) {
  const value = /\bPath\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(output)?.[1] ?? '';
  return value.split(';').map(item => item.trim().replace(/%([^%]+)%/g, (_, name) => env[name] ?? '')).filter(Boolean);
}

let registryDirs = /** @type {string[]} */ ([]);
/** On Windows, reads the registry PATH again so "Verificar de novo" finds what was installed while the app stayed open. No-op elsewhere. */
export async function refreshToolSearchDirs({ platform = process.platform, env = process.env, read = async (/** @type {string[]} */ args) => (await promisify(execFile)('reg', args, { timeout: 5000, windowsHide: true })).stdout } = {}) {
  if (platform !== 'win32') return;
  const keys = ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'HKCU\\Environment'];
  const found = await Promise.all(keys.map(key => read(['query', key, '/v', 'Path']).then(output => registryPathDirs(output, env), () => [])));
  registryDirs = [...new Set(found.flat())];
}

/** Where doctor and plan look for a tool beyond PATH: one list, so both say the same thing. */
export const toolSearchDirs = (/** @type {string[]} */ first = []) => [...first, ...GUI_PATH_DIRS, ...windowsToolDirs(), ...registryDirs, ...managedBinDirs];

/** Reads `xcrun simctl list runtimes`: an iOS runtime counts only when it is available on this Mac. */
export const hasIosRuntime = (/** @type {string} */ text) => text.split(/\r?\n/).some(line => /iOS\s+[\d.]+.*\(/i.test(line) && !/unavailable/i.test(line));

const WINDOWS_ENV_KEYS = ['USERPROFILE', 'TEMP', 'TMP', 'SystemRoot', 'COMSPEC', 'LOCALAPPDATA', 'APPDATA', 'PATHEXT'];
/** What a Windows child process needs beyond PATH to find its profile, temp folder and shell; empty elsewhere. */
export const windowsChildEnv = (platform = process.platform, source = process.env) => platform !== 'win32' ? {} :
  Object.fromEntries(WINDOWS_ENV_KEYS.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
