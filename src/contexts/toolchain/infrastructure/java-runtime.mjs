// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { access } from 'node:fs/promises';
import { promisify } from 'node:util';
import { installedJdk } from '../../build/infrastructure/native-build.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { JDK_MAJORS, javaBinary, toolSearchDirs } from './toolchains.mjs';

const execute = promisify(execFile);

/** The Java major in the text `java -version` prints ("17.0.9", "1.8.0_392"), or null. @param {string} text */
export const javaMajorOf = text => { const match = /version "(?:1\.)?(\d+)/.exec(text); return match ? Number(match[1]) : null; };

/** The JVM's own home folder, from `-XshowSettings:properties` ("java.home = ..."): right even behind the macOS shortcut at /usr/bin/java. @param {string} text */
export const javaHomeOf = text => /^\s*java\.home\s*=\s*(.+?)\s*$/m.exec(text)?.[1] ?? null;

/** A JVM may take long to start on a machine with an antivirus scanning every file: a generous time before it counts as not answering. */
export const JAVA_TIMEOUT_MS = 30000;

/** Runs the java, which says its version and home itself; a macOS shortcut with no Java behind it fails here, which is the point. A java that does not answer in time is `{ timedOut: true }`, not a missing one. @param {string} binary @returns {Promise<{ major: number, home: string } | { timedOut: true } | null>} */
const runJava = async binary => {
  try {
    const { stdout, stderr } = await execute(binary, ['-XshowSettings:properties', '-version'], { timeout: JAVA_TIMEOUT_MS, shell: false, maxBuffer: 1024 * 1024 });
    const text = `${stderr}${stdout}`, major = javaMajorOf(text), home = javaHomeOf(text);
    return major !== null && home ? { major, home } : null;
  } catch (error) { return /** @type {any} */ (error)?.killed === true || /** @type {any} */ (error)?.code === 'ETIMEDOUT' ? { timedOut: true } : null; }
};

/** @typedef {{ home: string, major: number, source: 'JAVA_HOME' | 'PATH' | 'installed' }} Found */
/** @typedef {Found | { timedOut: true, source: string } | null} Answer */

/**
 * The choice among answers, by fixed rules (never by who answered first): among the Java with at least `minMajor`, the major the project `prefer`s; else JAVA_HOME;
 * else the newest. Ties keep the order JAVA_HOME, PATH, installed. When none qualifies and one only ran out of time, `{ slow: true }`: "it took long to respond", never "not found".
 * @param {Answer[]} answers in that order @param {{ minMajor?: number, prefer?: number }} [rules]
 * @returns {Found | { slow: true } | null}
 */
export function chooseJava(answers, { minMajor = 0, prefer } = {}) {
  const found = /** @type {Found[]} */ (answers.filter(item => item && 'major' in item && item.major >= minMajor));
  const best = found.find(item => item.major === prefer) ?? found.find(item => item.source === 'JAVA_HOME')
    ?? found.reduce((top, item) => !top || item.major > top.major ? item : top, /** @type {Found | null} */ (null));
  if (best) return best;
  return answers.some(item => item && 'timedOut' in item) ? { slow: true } : null;
}

/**
 * Runs every candidate (JAVA_HOME, `java` on the PATH, the JDKs installed on the machine or by the Runner) and asks each its version and home.
 * It answers early only when no later answer could change the choice (the major wanted from an earlier-or-equal candidate, or JAVA_HOME itself); otherwise it waits for all,
 * each bounded by the time one java may take. `answers` holds everything that answered; `picked` is the choice.
 * @param {{ env?: NodeJS.ProcessEnv, minMajor?: number, prefer?: number, read?: (binary: string) => Promise<{ major: number, home: string } | { timedOut: true } | null>, onPath?: () => Promise<string>, installed?: (major: number) => Promise<string | null> }} [options]
 * @returns {Promise<{ answers: Answer[], picked: Found | { slow: true } | null }>}
 */
export async function askJavas({ env = process.env, minMajor = 0, prefer, read = runJava, onPath = () => resolveBinary('java', { extraDirs: toolSearchDirs() }), installed = installedJdk } = {}) {
  const exists = (/** @type {string} */ binary) => access(binary).then(() => true, () => false);
  const attempt = async (/** @type {string | null | undefined} */ binary, /** @type {'JAVA_HOME' | 'PATH' | 'installed'} */ source) => {
    if (!binary || !(await exists(binary))) return null;
    const found = await read(binary);
    return found ? { ...found, source } : null;
  };
  const homes = await Promise.all(JDK_MAJORS.map(major => installed(major).catch(() => null)));
  const candidates = [
    attempt(env.JAVA_HOME ? javaBinary(env.JAVA_HOME) : null, 'JAVA_HOME'),
    onPath().catch(() => null).then(binary => attempt(binary, 'PATH')),
    ...homes.map(home => attempt(home ? javaBinary(home) : null, 'installed')),
  ];
  return new Promise(resolve => {
    /** @type {(Answer | undefined)[]} */
    const answers = candidates.map(() => undefined);
    const settled = () => /** @type {Answer[]} */ (answers.map(answer => answer === undefined ? null : answer));
    const qualifies = (/** @type {Answer | undefined} */ answer) => Boolean(answer && 'major' in answer && answer.major >= minMajor);
    const decided = () => {
      // The wanted major decides once every candidate before it (which would win a tie) has answered; JAVA_HOME decides alone when no major is wanted.
      const first = answers.findIndex(answer => qualifies(answer) && /** @type {Found} */ (answer).major === prefer);
      if (prefer !== undefined && first >= 0 && answers.slice(0, first).every(answer => answer !== undefined)) return true;
      return prefer === undefined && qualifies(answers[0]);
    };
    const finish = () => resolve({ answers: settled(), picked: chooseJava(settled(), { minMajor, prefer }) });
    if (!candidates.length) return finish();
    for (const [index, candidate] of candidates.entries()) {
      void candidate.then(answer => {
        answers[index] = answer;
        if (answers.every(item => item !== undefined) || decided()) finish();
      });
    }
  });
}

/** The one Java every check and install uses; see `askJavas` for how it is found and `chooseJava` for how it is picked. @param {Parameters<typeof askJavas>[0]} [options] */
export async function resolveJava(options) {
  return (await askJavas(options)).picked;
}
