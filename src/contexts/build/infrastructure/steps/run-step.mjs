import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { spawn } from '../../../../shared/process/execution/child.mjs';
import { LONG_OPERATION_CEILING_MS, createIdleDeadline } from '../../../../shared/process/execution/idle-deadline.mjs';
import { killTree } from '../../../../shared/process/termination/kill-tree.mjs';
import { spawnTarget } from '../../../../shared/process/execution/resolve-binary.mjs';
import { redactValues } from '../../../../shared/text/sanitize.mjs';
import { stepActivity } from '../../../observation/infrastructure/logs/console/step-activity.mjs';
import { createStepOutput } from './step-output.mjs';

const OUTPUT_SLICE_MS = 8;
const OUTPUT_BACKLOG_BYTES = 1024 * 1024;
const MINUTE_MS = 60000;
/** Silence after which a step says what it is doing, and how often it says it again. */
const STEP_QUIET_MS = 30000;

/** A compiler can print hundreds of megabytes: what it prints is read in short slices between event loop turns, and its pipes pause while the backlog is large. */
function createBacklog(child, read) {
  const waiting = [];
  let bytes = 0, draining = null;
  const drain = () => draining ??= new Promise(resolve => setImmediate(function slice() {
    for (const started = performance.now(); waiting.length && performance.now() - started < OUTPUT_SLICE_MS;) {
      const [stream, chunk] = waiting.shift();
      bytes -= chunk.length;
      read(stream, chunk);
    }
    if (waiting.length) return setImmediate(slice);
    draining = null;
    child.stdout.resume(); child.stderr.resume();
    resolve();
  }));
  return { drain, add(stream, chunk) {
    waiting.push([stream, chunk]);
    bytes += chunk.length;
    if (bytes > OUTPUT_BACKLOG_BYTES) { child.stdout.pause(); child.stderr.pause(); }
    void drain();
  } };
}

/** A tool that downloads or compiles without printing looks frozen: past `quietMs` of silence, `say` tells what it is doing now. */
function watchSilence(pid, { quietMs, activity, say }) {
  let lastOutput = Date.now(), over = false;
  const timer = setInterval(async () => {
    const quiet = Date.now() - lastOutput;
    if (quiet < quietMs || !pid) return;
    const doing = await activity(pid).catch(() => '');
    if (over || Date.now() - lastOutput < quietMs) return;
    const minutes = Math.floor(quiet / MINUTE_MS);
    say(`Ainda em andamento${doing ? `: ${doing}` : ''}. Sem novas linhas há ${minutes ? `${minutes} min` : `${Math.round(quiet / 1000)} s`}.`);
  }, quietMs);
  timer.unref();
  return { heard: () => { lastOutput = Date.now(); }, end: () => { over = true; clearInterval(timer); } };
}

/** `beautifier` ({ file, args }) only changes what is shown: the output the causes are read from, and the file `rawPath`, stay the tool's own. */
export function runStep({ file, args, cwd, env, logStore, secretValues, workspaceRoot, signal, idleMs = 45 * MINUTE_MS, ceilingMs = LONG_OPERATION_CEILING_MS, beautifier = null, rawPath = null, quietMs = STEP_QUIET_MS, activity = stepActivity }) {
  return new Promise((resolve, reject) => {
    let writes = Promise.resolve(), timedOut = false, settled = false;
    const append = event => { const ts = new Date().toISOString(); writes = writes.then(() => logStore.append({ ts, ...event })).catch(() => {}); };
    const target = spawnTarget(file, args, { env });
    const child = spawn(target.file, target.args, { ...target.options, cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    const output = createStepOutput({ append, beautifier, cwd, env, rawPath, secretValues, workspaceRoot });
    const backlog = createBacklog(child, output.read);
    const silence = watchSilence(child.pid, { quietMs, activity, say: message => append({ channel: 'runner', severity: 'info', code: 'NATIVE_STEP_WORKING', message: redactValues(message, secretValues) }) });
    const kill = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    // Compilers can run for a long time: silence for `idleMs` stops the step, and so does the generous total ceiling.
    const expire = () => { timedOut = true; kill(); };
    const idle = createIdleDeadline(idleMs, expire, { ceilingMs, onCeiling: expire });
    signal?.addEventListener('abort', kill, { once: true });
    const end = () => { silence.end(); idle.clear(); signal?.removeEventListener('abort', kill); };
    for (const stream of ['stdout', 'stderr']) child[stream].on('data', chunk => { idle.touch(); silence.heard(); backlog.add(stream, chunk); });
    child.once('error', error => { end(); if (!settled) { settled = true; reject(new RunnerError('COMMAND_NOT_STARTED', { reason: error.code })); } });
    child.once('close', async code => {
      end();
      await backlog.drain();
      await output.close();
      await writes;
      if (settled) return;
      settled = true;
      if (signal?.aborted) reject(signal.reason ?? new RunnerError('SESSION_STOPPED'));
      else if (timedOut) reject(new RunnerError('NATIVE_BUILD_TIMEOUT'));
      else resolve({ code, output: output.text() });
    });
  });
}
