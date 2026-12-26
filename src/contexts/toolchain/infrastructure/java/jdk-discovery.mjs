import { access, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { androidStudioPlaces, studioJava } from '../android/android-studio.mjs';

export async function javaHomeMajor(home) {
  const version = (await readFile(path.join(home, 'release'), 'utf8').catch(() => '')).match(/^JAVA_VERSION="(?:1\.)?(\d+)/m);
  return version ? Number(version[1]) : null;
}
export const present = file => access(file).then(() => true, () => false);

/** Where each system, package manager and IDE keeps its JDKs: `many` holds one per folder, `one` is a JDK. */
export function jdkPlaces({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  const own = ['.sdkman/candidates/java', '.jdks', '.asdf/installs/java', '.local/share/mise/installs/java'].map(folder => path.join(home, folder));
  const studios = androidStudioPlaces({ platform, env, home }).map(place => studioJava(place, platform));
  if (platform === 'darwin') return { many: ['/Library/Java/JavaVirtualMachines', path.join(home, 'Library/Java/JavaVirtualMachines'), '/opt/homebrew/opt', '/usr/local/opt', ...own],
    one: studios };
  if (platform === 'win32') {
    const programs = [env.ProgramFiles ?? 'C:\\Program Files', env['ProgramFiles(x86)']].filter(Boolean);
    return { many: [...programs.flatMap(base => ['Java', 'Eclipse Adoptium', 'Microsoft', 'Amazon Corretto', 'Zulu', 'BellSoft'].map(name => path.join(base, name))), ...own], one: studios };
  }
  return { many: ['/usr/lib/jvm', '/usr/java', ...own], one: studios };
}

/** The JDKs already on the computer, by major: only files are read, no Java is started. A JRE (no compiler) does not build an app, so it does not count. */
export async function discoverJdks({ platform = process.platform, places = jdkPlaces({ platform }) } = {}) {
  const inside = await Promise.all(places.many.map(async folder => (await readdir(folder).catch(() => [])).filter(name => !folder.endsWith('/opt') || /^openjdk(?:@\d+)?$/.test(name)).sort().map(name => path.join(folder, name))));
  const homes = await Promise.all([...inside.flat(), ...places.one].map(async folder => {
    for (const home of platform === 'darwin' ? [path.join(folder, 'Contents/Home'), path.join(folder, 'libexec/openjdk.jdk/Contents/Home'), folder] : [folder]) {
      const major = await javaHomeMajor(home);
      if (major && await present(path.join(home, 'bin', platform === 'win32' ? 'javac.exe' : 'javac'))) return { major, home };
    }
    return null;
  }));
  const found = new Map();
  for (const item of homes) if (item && !found.has(item.major)) found.set(item.major, item.home);
  return found;
}
