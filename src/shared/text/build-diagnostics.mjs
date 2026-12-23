import path from 'node:path';
import { redactValues, sanitizeLogEvent } from './sanitize.mjs';

// Only recognized build diagnostics become readable lines; any other output may hold
// unrecognizable secrets and stays a byte count. Known secret values are removed verbatim.
// `[!]` is how xcbeautify marks a warning and how CocoaPods marks everything it says; only what CocoaPods says of a failure is an error. `[x]` is xcbeautify's error.
const BRACKET_FAILURE = /^\[!\] (?:Unable to|Failed to|Could not|CocoaPods could not|Invalid |No `?Podfile|Error |An error|Oh no|\/usr\/bin\/)|^\[x\] /;
/** A warning as xcbeautify and CocoaPods mark it. @param {string} line */
export const isBracketWarning = line => /^\[!\] /.test(line) && !BRACKET_FAILURE.test(line);
const DIAGNOSTICS = [
  // A shell that cannot find the tool a script calls (exit 127), a missing module or a busy port: the cause of a start that dies at once.
  [/(?:command not found|: not found|No such file or directory|Cannot find module|MODULE_NOT_FOUND|\bENOENT\b|already in use|EADDRINUSE)/, 'error'],
  // Compilers report causes as `<file>: error: ...`; without these lines a failed native build has no explanation.
  [/(?:^|: )(?:fatal )?error: |^The following build commands failed:|^> Task :\S+ FAILED$/, 'error'],
  [/^(✘ \[ERROR\]|ERROR\b|Error: |error TS\d+|(?:✖ )?Failed to compile|FAILURE: |\* What went wrong:|BUILD FAILED|\*\* BUILD FAILED \*\*|e: |\S+\.(?:swift|m|kt|java|gradle):\d+(?::\d+)?: error\b|\S+\.(?:ts|html|s?css|js|mjs):\d+:\d+ - error\b)/, 'error'],
  [BRACKET_FAILURE, 'error'],
  [/^\[!\] /, 'warn'],
  // Gradle's "What went wrong" body: without these lines a failed build has no cause in the log.
  [/^(Execution failed for task|A problem occurred|Could not (?:resolve|find|determine|get|create|open|read)|Caused by: |Failed to |> (?:Could not|Failed|A failure|A problem|Execution failed|Unable to|Compilation failed|There were failing|Received status code|Connect to |Connect timed out|Read timed out|Connection refused|No route to host|Proxy|PKIX path|Remote host terminated|No cached version|\S*Exception\b))/, 'error'],
  // Project scripts in Portuguese ("[runner] ERRO: ...") must not vanish from the log either.
  [/^(?:\[[^\]]{1,30}\] )?(?:ERRO|Erro|FALHA|Falha)\b|^❌/, 'error'],
  [/^(?:\[[^\]]{1,30}\] )?(?:AVISO|Aviso|ATENÇÃO)\b|^⚠/, 'warn'],
  [/^(▲ \[WARNING\]|WARNING\b|Warning: )/, 'warn'],
  [/^(BUILD SUCCESSFUL|\*\* BUILD SUCCEEDED \*\*|> Task :\S+(?: (?:FAILED|NO-SOURCE))?$|Pod installation complete|\[capacitor\]|✔ Copying|✔ copy |✔ |Application bundle generation (complete|failed)|Compiled successfully|Build at: |Initial (chunk files|total)|Watch mode enabled|\*\* Angular Live Development Server)/, 'info'],
];

// The public facts the Runner itself sets (runnerVariables in start-session); any other CI_*/MR_* may be a team secret.
const LOOPBACK_URL = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[A-Za-z0-9_.~%/-]*)?$/;
const NETWORK_ADDRESS = /^(?:\d{1,5}|localhost|\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?)$/;
const RUNNER_PUBLIC_VARIABLES = new Set(['MR_ENVIRONMENT', 'MR_PLATFORM', 'MR_VARIANT', 'MR_SESSION_ID', 'MR_GIT_SHA', 'MR_GIT_REF',
  'CI_PLATFORM', 'CI_GIT_COMMIT_SHA', 'CI_GIT_REF', 'CI_GIT_REF_TYPE', 'CI_BUILD_ID', 'CI_AUTOMATED_BUILD']);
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
