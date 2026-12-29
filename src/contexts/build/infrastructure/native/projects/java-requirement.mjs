import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { javaRequirement } from '../../../domain/versions/java-requirement.mjs';
import { JAVA_FILES } from '../../../domain/versions/java-requirement.constants.mjs';
import { androidSdkPath } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { installMissingJdk } from '../../../../toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { jdkFor } from '../../../../toolchain/infrastructure/java/jdk.mjs';
import { withLoginEnv } from '../../../../toolchain/infrastructure/environment/login/login-env.mjs';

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
