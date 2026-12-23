// @ts-check
import { capacitorNeeds } from './capacitor-needs.mjs';

/** Where an Android project says which Java it needs, relative to the app's package. */
export const JAVA_FILES = Object.freeze(['android/build.gradle', 'android/build.gradle.kts', 'android/settings.gradle', 'android/settings.gradle.kts', 'android/variables.gradle', 'android/gradle.properties',
  'android/gradle/libs.versions.toml', 'android/gradle/wrapper/gradle-wrapper.properties', 'android/app/build.gradle', 'android/app/build.gradle.kts', 'android/app/capacitor.build.gradle', 'package.json']);

const NEWEST = 21;
/** @param {string | null | undefined} text @returns {[number, number, number] | null} */
const versionOf = text => { const found = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(text ?? '')); return found ? [Number(found[1]), Number(found[2] ?? 0), Number(found[3] ?? 0)] : null; };
/** @param {number[]} version @param {number[]} floor */
const atLeast = (version, floor) => { for (const [index, part] of floor.entries()) if (version[index] !== part) return version[index] > part; return true; };
/** @param {number[]} version @param {[number[], number][]} steps newest first @param {number} oldest */
const step = (version, steps, oldest) => steps.find(([floor]) => atLeast(version, floor))?.[1] ?? oldest;
const withoutComments = (/** @type {string} */ text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

/** Java major an Android Gradle Plugin version needs (Appflow's mapping). @param {string | null | undefined} version */
export function javaMajorForAgp(version) {
  const parsed = versionOf(version);
  return parsed ? step(parsed, [[[8, 7, 2], 21], [[8, 0, 0], 17], [[7, 0, 0], 11]], 8) : NEWEST;
}

/** The newest long-term Java each Gradle runs on (Gradle's compatibility matrix): a newer one stops the build before it starts. @param {number[]} gradle */
const javaCeiling = gradle => step(gradle, [[[9, 1, 0], 25], [[8, 5, 0], 21], [[7, 3, 0], 17], [[5, 0, 0], 11]], 8);

/** The plugin version the project declares, literal or through a variable set in any of its files. @param {Record<string, string>} files */
function agpVersion(files) {
  const texts = Object.values(files);
  for (const text of texts) {
    const dep = /com\.android\.tools\.build:gradle:(\$?\{?)([\w.-]+)\}?/.exec(text);
    if (dep && !dep[1]) return dep[2];
    if (dep) {
      const name = dep[2].split('.').at(-1);
      const assigned = new RegExp(`\\b${name}\\s*=\\s*['"]?([\\d][\\w.-]*)`);
      for (const other of texts) { const found = assigned.exec(other); if (found) return found[1]; }
    }
    const plugin = /['"]com\.android\.(?:application|library)['"]\)?\s+version\s+\(?['"]([^'"]+)['"]/.exec(text);
    if (plugin) return plugin[1];
  }
  return /^\s*(?:agp|androidGradlePlugin|android-gradle-plugin)\s*=\s*"([^"]+)"/m.exec(files['android/gradle/libs.versions.toml'] ?? '')?.[1] ?? null;
}

const DECLARED = [/\bVERSION_(?:1_)?(\d+)\b/g, /\bJVM_(?:1_)?(\d+)\b/g, /\bjvmTarget\s*=?\s*['"](?:1\.)?(\d+)['"]/g, /\bjvmToolchain\s*\(\s*(\d+)/g, /\bJavaLanguageVersion\.of\s*\(\s*(\d+)/g];
/** @param {Record<string, string>} files */
const declaredMajors = files => Object.entries(files).filter(([name]) => /\.gradle(?:\.kts)?$/.test(name))
  .flatMap(([, text]) => DECLARED.flatMap(pattern => [...withoutComments(text).matchAll(pattern)].map(match => Number(match[1]))));

/**
 * The Java one project builds with: `major` is what it asks for and `max` the newest its Gradle accepts, so any Java from one to the other serves it.
 * It comes only from the project's own files, never from the machine: two projects that ask for different ones each get theirs.
 * @param {Record<string, string>} files the texts of JAVA_FILES that exist @param {string | undefined} [override] OVERRIDE_JAVA_VERSION, which has the last word
 * @returns {{ major: number, max: number }}
 */
export function javaRequirement(files, override) {
  const forced = String(override ?? '').trim();
  if (/^\d{1,2}$/.test(forced)) return { major: Number(forced), max: Number(forced) };
  const agp = agpVersion(files);
  const gradle = versionOf(/gradle-([\d.]+)-/.exec(files['android/gradle/wrapper/gradle-wrapper.properties'] ?? '')?.[1]);
  const base = agp ? javaMajorForAgp(agp) : capacitorNeeds(files['package.json'])?.java ?? (gradle ? Math.min(javaCeiling(gradle), NEWEST) : NEWEST);
  // Without the Gradle version, only what the project itself asks for is sure to run.
  const max = gradle ? javaCeiling(gradle) : Math.max(base, 11);
  return { major: Math.min(Math.max(base, ...declaredMajors(files)), max), max };
}

/** @param {number | null | undefined} major @param {{ major: number, max: number }} need */
export const servesProject = (major, need) => typeof major === 'number' && major >= need.major && major <= need.max;
