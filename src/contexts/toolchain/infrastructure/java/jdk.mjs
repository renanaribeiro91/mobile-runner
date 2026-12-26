import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { javaBinary, managedJdkHome } from '../environment/tools/toolchains.mjs';
import { JDK_MAJORS } from '../environment/tools/toolchains.constants.mjs';
import { javaHomeMajor, present, discoverJdks } from './jdk-discovery.mjs';

// macOS ships java_home to pick an installed JDK by major version; elsewhere the known folders say; the JDK the Runner installed comes after the user's own.
export async function installedJdk(major, { platform = process.platform, ask = args => exec('/usr/libexec/java_home', args, { timeout: 5000 }), discover = () => discoverJdks({ platform }) } = {}) {
  if (!Number.isInteger(major)) return null;
  if (platform === 'darwin') {
    // Without --failfast, java_home answers the default JDK when this major is absent: the home's own release file has the last word.
    try {
      const home = (await ask(['--failfast', '-v', String(major)])).stdout.trim();
      if (home && await javaHomeMajor(home) === major) return home;
    } catch { /* Try the Runner's JDK. */ }
  }
  const own = (await discover()).get(major);
  if (own) return own;
  const home = managedJdkHome(major);
  return await present(javaBinary(home)) ? home : null;
}

const jdkChoices = new Map();
/** Forgets the chosen JDKs: called when the Runner installs one, which may be the very version a project needs. */
export const forgetJdkChoices = () => jdkChoices.clear();

const serves = (major, { major: needed, max }) => major >= needed && major <= max;
/** The majors that serve a project, the one it asks for first and then the closest to it. */
const servingMajors = need => [...new Set([need.major, ...JDK_MAJORS.filter(major => serves(major, need)).sort((a, b) => a - b)])];
/** The major to install for a project, among those the Runner installs; null when none serves it. */
export const installableMajor = need => servingMajors(need).find(major => JDK_MAJORS.includes(major)) ?? null;
/** A JDK of this computer that serves the project, or null. */
export async function servingJdk(need, installed = installedJdk) {
  for (const major of servingMajors(need)) { const home = await installed(major); if (home) return { home, major }; }
  return null;
}

/**
 * The JDK the Android build of one project runs with: JAVA_HOME when it serves the project, else one of the computer that does, else the one `install` brings.
 * Only the build's own environment changes, so a project that needs another Java never affects the rest. With nothing that serves, what there is, for the build to say why.
 * Asked twice per build (the native digest and the build itself), so a found JDK is kept while its folder is still there.
 */
export async function jdkFor(work, need, env, { installed = installedJdk, install = null } = {}) {
  const key = `${work}\0${env.JAVA_HOME ?? ''}\0${need.major}\0${need.max}`;
  const kept = jdkChoices.get(key);
  if (kept && await present(javaBinary(kept.home))) return kept;
  const choice = await pickJdk(need, env, installed, install);
  // One that does not serve is looked for again: the right JDK may have been installed by hand since.
  if (choice.home && (choice.major === null || serves(choice.major, need))) jdkChoices.set(key, choice); else jdkChoices.delete(key);
  return choice;
}

async function pickJdk(need, env, installed, install) {
  const needed = need.major;
  const given = env.JAVA_HOME && await present(javaBinary(env.JAVA_HOME)) ? { home: env.JAVA_HOME, needed, major: await javaHomeMajor(env.JAVA_HOME), given: true } : null;
  if (given && (given.major === null || serves(given.major, need))) return given;
  const found = await servingJdk(need, installed);
  if (found) return { ...found, needed, given: false };
  const major = install && installableMajor(need), home = major && await install(major);
  if (home) return { home, needed, major, given: false };
  if (given) return given;
  for (const other of JDK_MAJORS) { const fallback = await installed(other); if (fallback) return { home: fallback, needed, major: other, given: false }; }
  return { home: null, needed, major: null, given: false };
}
