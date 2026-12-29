// @ts-check
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { managedBinDirs, managedCocoaPodsBin } from './toolchains.mjs';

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
export async function refreshToolSearchDirs({ platform = process.platform, env = process.env, read = async (/** @type {string[]} */ args) => (await exec('reg', args, { timeout: 5000, windowsHide: true })).stdout } = {}) {
  if (platform !== 'win32') return;
  const keys = ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'HKCU\\Environment'];
  const found = await Promise.all(keys.map(key => read(['query', key, '/v', 'Path']).then(output => registryPathDirs(output, env), () => [])));
  registryDirs = [...new Set(found.flat())];
  // Everything the Runner starts looks in its own PATH: what was installed while it was open goes at the end of it, so nothing asks for a restart.
  const known = new Set((env.PATH ?? '').split(';').map(folder => folder.toLowerCase()));
  const added = registryDirs.filter(folder => !known.has(folder.toLowerCase()));
  if (added.length) env.PATH = [env.PATH, ...added].filter(Boolean).join(';');
}

/** Where doctor and plan look for a tool beyond PATH: one list, so both say the same thing. */
export const toolSearchDirs = (/** @type {string[]} */ first = []) => [...first, managedCocoaPodsBin, ...GUI_PATH_DIRS, ...windowsToolDirs(), ...registryDirs, ...managedBinDirs];
