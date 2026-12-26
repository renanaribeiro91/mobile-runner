import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { javaRequirement } from '../../../domain/java-requirement.mjs';
import { JAVA_FILES } from '../../../domain/java-requirement.constants.mjs';
import { androidSdkPath } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { installMissingJdk } from '../../../../toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { jdkFor } from '../../../../toolchain/infrastructure/java/jdk.mjs';
import { withLoginEnv } from '../../../../toolchain/infrastructure/environment/login/login-env.mjs';

const capitalize = text => text[0].toUpperCase() + text.slice(1);

/** The Java a project needs, from its own files; `read` answers the text of one, or null when it does not exist (a folder, a commit). */
export async function readJavaRequirement(read, env = {}) {
  const texts = await Promise.all(JAVA_FILES.map(async name => [name, await read(name).catch(() => null)]));
  return javaRequirement(Object.fromEntries(texts.filter(([, text]) => text)), env.OVERRIDE_JAVA_VERSION);
}
export const requiredJava = (work, env) => readJavaRequirement(name => readFile(path.join(work, name), 'utf8'), env);

/** The JDK a build of `work` runs with; the version it needs and the computer does not have is installed, beside the others. */
export const chooseJdk = async (work, env, deps) => jdkFor(work, await requiredJava(work, env), env, deps);

/** What compiles the Android app besides its own files: the JDK actually picked and the SDK's build tools and platforms. Null when no JDK is found. */
export async function androidToolchain(work, env = {}, { install = installMissingJdk } = {}) {
  const childEnv = { ...await withLoginEnv(), ...env };
  const { home } = await chooseJdk(work, childEnv, { install });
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
