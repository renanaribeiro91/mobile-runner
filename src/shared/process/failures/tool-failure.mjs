import { RunnerError } from '../../domain/errors/errors.mjs';
import { sanitizeLogEvent } from '../../text/sanitize.mjs';

const ERROR_LINE = /\b(?:error|fail(?:ed|ure)?|denied|not found|unable|cannot|can't|invalid|refused|timed out|no such)\b/i;

/**
 * A failed external tool as a Runner error that keeps the tool's own words: its last lines (secrets redacted) go to the
 * session log, and the last line that names a problem is the cause shown next to the Runner's sentence.
 */
export function toolFailure(code, error, source) {
  if (error instanceof RunnerError) return error;
  const said = `${error?.stderr ?? ''}\n${error?.stdout ?? ''}`.trim() || String(error?.message ?? '');
  const output = sanitizeLogEvent({ message: said }).message.split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean).slice(-30);
  const cause = (output.findLast(line => ERROR_LINE.test(line)) ?? output.at(-1))?.trim().slice(0, 300);
  return new RunnerError(code, { ...(source ? { source } : {}), ...(output.length ? { output } : {}), ...(cause ? { cause } : {}) });
}
