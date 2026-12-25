import path from 'node:path';
import { redactValues, sanitizeLogEvent } from './sanitize.mjs';
import { BRACKET_FAILURE, DIAGNOSTICS, LOOPBACK_URL, NETWORK_ADDRESS, RUNNER_PUBLIC_VARIABLES } from './build-diagnostics.constants.mjs';

/** A warning as xcbeautify and CocoaPods mark it. @param {string} line */
export const isBracketWarning = line => /^\[!\] /.test(line) && !BRACKET_FAILURE.test(line);

/** Values hidden from logs: everything from the user's environment except the Runner's own public facts. Longest first, so a value never leaks around a shorter one it contains. */
export function redactableValues(env) {
  // A loopback address (a linked session's output) or a bare host or port carries no secret; hiding it would only blur diagnostics.
  return Object.entries(env).filter(([key, value]) => !RUNNER_PUBLIC_VARIABLES.has(key) && typeof value === 'string' && value.length >= 4 && !LOOPBACK_URL.test(value) && !NETWORK_ADDRESS.test(value))
    .map(([, value]) => value)
    // A value that spans lines (a certificate, a key) is also hidden line by line: its lines reach the output in separate reads.
    .flatMap(value => value.includes('\n') ? [value, ...value.split(/\r?\n/).filter(piece => piece.trim().length >= 4)] : [value])
    .sort((a, b) => b.length - a.length);
}

/** Every line is kept, in order; `fallback` is the severity of lines no rule recognizes (the body of a block already known to be the cause). */
export function buildDiagnostics(text, secretValues = [], workspace = '', fallback = 'info') {
  let clean = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '\n');
  clean = redactValues(clean, secretValues);
  if (workspace) clean = clean.split(workspace + path.sep).join('<workspace>/');
  const lines = []; let dropped = 0;
  for (const raw of clean.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const severity = DIAGNOSTICS.find(([pattern]) => pattern.test(line.trim()))?.[1] ?? fallback;
    if (lines.length >= 100) { dropped++; continue; }
    lines.push({ severity, message: sanitizeLogEvent({ message: line.slice(0, 2000) }).message });
  }
  return { lines, dropped };
}

// IPC diagnostics are framed by complete lines so secrets split across OS reads
// are redacted before any text reaches the persistent log store.
export function createDiagnosticLineReader(maxBytes = 16384) {
  let pending = Buffer.alloc(0);
  let oversized = false;
  return {
    push(chunk) {
      const lines = [];
      let start = 0;
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] !== 10 && chunk[i] !== 13) continue;
        const part = chunk.subarray(start, i);
        if (!oversized && pending.length + part.length <= maxBytes) {
          lines.push(Buffer.concat([pending, part]).toString('utf8'));
        }
        pending = Buffer.alloc(0);
        oversized = false;
        start = i + 1;
      }
      const rest = chunk.subarray(start);
      if (!oversized && pending.length + rest.length <= maxBytes) pending = Buffer.concat([pending, rest]);
      else { pending = Buffer.alloc(0); oversized = true; }
      return lines;
    },
    finish() {
      const line = !oversized && pending.length ? pending.toString('utf8') : null;
      pending = Buffer.alloc(0);
      oversized = false;
      return line;
    },
  };
}
