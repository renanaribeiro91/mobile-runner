import { execFile } from '../../../shared/process/child.mjs';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { javaBinary, managedJdkHome } from './toolchains.mjs';

const execFileAsync = promisify(execFile);

export async function javaHomeMajor(home) {
  const version = (await readFile(path.join(home, 'release'), 'utf8').catch(() => '')).match(/^JAVA_VERSION="(?:1\.)?(\d+)/m);
  return version ? Number(version[1]) : null;
}

// macOS ships java_home to pick an installed JDK by major version; the JDK the Runner installed comes after the user's own.
export async function installedJdk(major, { platform = process.platform, ask = args => execFileAsync('/usr/libexec/java_home', args, { timeout: 5000 }) } = {}) {
  if (!Number.isInteger(major)) return null;
  if (platform === 'darwin') {
    // Without --failfast, java_home answers the default JDK when this major is absent: the home's own release file has the last word.
    try {
      const home = (await ask(['--failfast', '-v', String(major)])).stdout.trim();
      if (home && await javaHomeMajor(home) === major) return home;
    } catch { /* Try the Runner's JDK. */ }
  }
  const home = managedJdkHome(major);
  return access(javaBinary(home)).then(() => home, () => null);
}

const jdkChoices = new Map();
/** Forgets the chosen JDKs: called when the Runner installs one, which may be the very version a project needs. */
export const forgetJdkChoices = () => jdkChoices.clear();

/**
 * The JDK the Android build runs with: JAVA_HOME as given, else the project's major, else the newest installed fallback.
 * Asked twice per build (the native digest and the build itself), so a found JDK is kept while its folder is still there.
 */
export async function jdkFor(work, needed, env, installed = installedJdk) {
  const key = `${work}\0${env.JAVA_HOME ?? ''}\0${needed}`;
  const kept = jdkChoices.get(key);
  // A fallback (not the major the project needs) is looked for again: the right JDK may have been installed by hand since.
  if (kept && (kept.given || kept.major === needed) && await access(javaBinary(kept.home)).then(() => true, () => false)) return kept;
  const choice = await pickJdk(needed, env, installed);
  if (choice.home) jdkChoices.set(key, choice); else jdkChoices.delete(key);
  return choice;
}

async function pickJdk(needed, env, installed) {
  if (env.JAVA_HOME) return { home: env.JAVA_HOME, needed, major: await javaHomeMajor(env.JAVA_HOME), given: true };
  for (const major of [needed, ...[21, 17, 11].filter(candidate => candidate !== needed)]) {
    const home = await installed(major);
    if (home) return { home, needed, major, given: false };
  }
  return { home: null, needed, major: null, given: false };
}
