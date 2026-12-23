import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../shared/domain/errors.mjs';
import { androidSdkPath } from '../../toolchain/infrastructure/android-sdk.mjs';
import { jdkFor } from '../../toolchain/infrastructure/jdk.mjs';
import { withLoginEnv } from '../../toolchain/infrastructure/login-env.mjs';

const capitalize = text => text[0].toUpperCase() + text.slice(1);

/** Java major an Android Gradle Plugin version needs (Appflow's mapping); unknown versions get the newest. */
export function javaMajorForAgp(version) {
  const [major, minor = 0, patch = 0] = String(version ?? '').match(/^\d+(?:\.\d+){0,2}/)?.[0].split('.').map(Number) ?? [];
  if (!Number.isInteger(major)) return 21;
  if (major <= 6) return 8;
  if (major === 7) return 11;
  if (major === 8 && (minor < 7 || (minor === 7 && patch < 2))) return 17;
  return 21;
}

/** AGP version declared by the project (build.gradle[.kts], settings plugins block or version catalog); null when not found. */
async function androidAgpVersion(work) {
  const read = async file => readFile(path.join(work, 'android', file), 'utf8').catch(() => '');
  const [build, buildKts, settings, settingsKts, catalog] = await Promise.all(['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'gradle/libs.versions.toml'].map(read));
  for (const text of [build, buildKts]) {
    const dep = text.match(/com\.android\.tools\.build:gradle:(\$?\{?)([\w.-]+)\}?/);
    if (dep && !dep[1]) return dep[2];
    const variable = dep && text.match(new RegExp(`\\b${dep[2]}\\s*=\\s*['"]([^'"]+)['"]`));
    if (variable) return variable[1];
  }
  for (const text of [build, buildKts, settings, settingsKts]) {
    const plugin = text.match(/['"]com\.android\.(?:application|library)['"]\)?\s+version\s+\(?['"]([^'"]+)['"]/);
    if (plugin) return plugin[1];
  }
  return catalog.match(/^\s*(?:agp|androidGradlePlugin)\s*=\s*"([^"]+)"/m)?.[1] ?? null;
}

export async function androidJavaMajor(work) {
  return javaMajorForAgp(await androidAgpVersion(work));
}

/** OVERRIDE_JAVA_VERSION from the linked environment wins over the AGP-derived major (Appflow cookbook). */
export async function requiredJavaMajor(work, env = {}) {
  const override = String(env.OVERRIDE_JAVA_VERSION ?? '').trim();
  return /^\d{1,2}$/.test(override) ? Number(override) : androidJavaMajor(work);
}

export const chooseJdk = async (work, env, installed) => jdkFor(work, await requiredJavaMajor(work, env), env, installed);

/** What compiles the Android app besides its own files: the JDK actually picked and the SDK's build tools and platforms. Null when no JDK is found. */
export async function androidToolchain(work, env = {}) {
  const childEnv = { ...await withLoginEnv(), ...env };
  const { home } = await chooseJdk(work, childEnv);
  if (!home) return null;
  const sdk = androidSdkPath(childEnv);
  const listed = folder => readdir(path.join(sdk, folder)).then(names => names.sort(), () => []);
  return { jdk: home, release: await readFile(path.join(home, 'release'), 'utf8').catch(() => null), sdk, buildTools: await listed('build-tools'), platforms: await listed('platforms') };
}

/** The names of the flavors declared in `productFlavors { ... }` (brace-balanced, whatever the indentation); null when the file declares none. */
export function flavorNames(source) {
  const open = source.search(/productFlavors\s*\{/);
  if (open < 0) return null;
  const names = [];
  let depth = 0, head = '';
  for (let index = source.indexOf('{', open) + 1; index < source.length; index++) {
    const char = source[index];
    if (char === '{') { if (depth++ === 0) { const name = /([A-Za-z][A-Za-z0-9_]*)"?\)?\s*$/.exec(head)?.[1]; if (name) names.push(name); } head = ''; }
    else if (char === '}') { if (depth-- === 0) break; head = ''; }
    else if (depth === 0) head += char;
  }
  return names;
}

// Gradle task for this environment: the flavor the manifest maps to it, else a flavor with its name; no flavors → plain build type.
export async function gradleTask(work, stage, flavorChoice, flavorByStage = {}) {
  let source = '';
  for (const name of ['build.gradle', 'build.gradle.kts']) source ||= await readFile(path.join(work, 'android/app', name), 'utf8').catch(() => '');
  const flavors = flavorNames(source);
  if (!flavors) return 'assembleDebug';
  const chosen = flavorChoice ?? flavorByStage?.[stage];
  const flavor = chosen ? flavors.find(name => name === chosen) : flavors.find(name => name.toLowerCase() === stage);
  requireCondition(flavor, 'STAGE_UNSUPPORTED', { flavors });
  return `assemble${capitalize(flavor)}Debug`;
}

// Windows runs only the wrapper's .bat; elsewhere bash runs the script whatever its mode.
export const gradleLauncher = hostPlatform => hostPlatform === 'win32' ? ['android/gradlew.bat'] : ['bash', 'android/gradlew'];
