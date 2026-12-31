// @ts-check
import { NATIVE_CAUSES } from './native-repair.constants.mjs';

/** Bounded retry: each cause gets one repair attempt per build, or its own `attempts` when the cause is a flaky network step. */
export function createRepairPolicy() {
  const attempted = new Map();
  return {
    shouldRepair(cause) {
      const used = attempted.get(cause) ?? 0;
      if (!NATIVE_CAUSES[cause]?.repairable || used >= (NATIVE_CAUSES[cause].attempts ?? 1)) return false;
      attempted.set(cause, used + 1);
      return true;
    },
  };
}

/** Final failure code for a step: the cause's own code when known, otherwise the generic build failure. */
export const nativeFailureCode = cause => NATIVE_CAUSES[cause]?.unrecoveredCode ?? 'NATIVE_BUILD_FAILED';

const oneLine = text => text.replace(/\s+/g, ' ').trim().slice(0, 200);

/**
 * The cause a build tool itself gave for a failure it could not repair, in one short line: Gradle's own "What went wrong" (its first "> " reason, or
 * the headline when it has none), xcodebuild's first "error:" line or, without one, what the script or tool it ran said last. Undefined for any other step: the log keeps the rest.
 * @param {string} output @param {{ gradle?: boolean, xcode?: boolean }} [step]
 */
export function buildFailureCause(output, step = {}) {
  if (typeof output !== 'string') return undefined;
  if (step.gradle) {
    const block = /\* What went wrong:\r?\n([\s\S]*?)(?:\r?\n\r?\n|\r?\n\* |$)/.exec(output)?.[1];
    const lines = (block ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const reason = lines.find(line => line.startsWith('>'))?.replace(/^>\s*/, '') ?? lines[0];
    if (reason) return oneLine(reason);
    const compiler = /^(?:e: (?:\S+: )?(.+)|.*?\berror: (.+))$/m.exec(output);
    return compiler ? oneLine(compiler[1] ?? compiler[2]) : undefined;
  }
  if (step.xcode) {
    const found = /(?:^|: )error: (.+)$/m.exec(output);
    if (found) return oneLine(found[1]);
    const said = /^(.+)\r?\nCommand \S+ failed with a nonzero exit code$/m.exec(output)?.[1];
    return said ? oneLine(said.replace(/^.*?: line \d+: /, '')) : undefined;
  }
  return undefined;
}
