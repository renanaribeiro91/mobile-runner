import { createWriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { spawn } from '../../../shared/process/child.mjs';
import { LONG_OPERATION_CEILING_MS, createIdleDeadline } from '../../../shared/process/idle-deadline.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { createOutputBlocks } from '../../../shared/process/output-blocks.mjs';
import { spawnTarget } from '../../../shared/process/resolve-binary.mjs';
import { createDiagnosticLineReader } from '../../../shared/text/build-diagnostics.mjs';
import { redactValues } from '../../../shared/text/sanitize.mjs';
import { createBuildPresenter } from '../../observation/domain/build-log.mjs';
import { stepActivity } from '../../observation/infrastructure/logs/step-activity.mjs';

const OUTPUT_SLICE_MS = 8;
const OUTPUT_BACKLOG_BYTES = 1024 * 1024;
const CAUSE_LINE = /error|No such file|not found|failed|unable|out of sync|sandbox/i;
const RAW_LOG_LIMIT_BYTES = 64 * 1024 * 1024;
const BEAUTIFIER_EXIT_MS = 5000;

/** `beautifier` ({ file, args }) only changes what is shown: the output the causes are read from, and the file `rawPath`, stay the tool's own. */
export function runStep({ file, args, cwd, env, logStore, secretValues, workspaceRoot, signal, idleMs = 45 * 60000, ceilingMs = LONG_OPERATION_CEILING_MS, beautifier = null, rawPath = null, quietMs = STEP_QUIET_MS, activity = stepActivity }) {
  return new Promise((resolve, reject) => {
    const target = spawnTarget(file, args, { env });
    const child = spawn(target.file, target.args, { ...target.options, cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let writes = Promise.resolve(); let settled = false; let timedOut = false; let tail = ''; let causes = '';
    const blocks = createOutputBlocks({ secretValues, workspace: workspaceRoot, emit: block => {
      writes = writes.then(() => logStore.append({ channel: 'build', code: 'NATIVE_BUILD_DIAGNOSTIC', source: 'Compilação do app', ts: new Date().toISOString(), ...block })).catch(() => {});
    } });
    const kill = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    // Compilers can run for a long time: silence for `idleMs` stops the step, and so does the generous total ceiling.
    const expire = () => { timedOut = true; kill(); };
    const idle = createIdleDeadline(idleMs, expire, { ceilingMs, onCeiling: expire });
    const onAbort = () => kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    // A tool that downloads or compiles without printing looks frozen: past `quietMs` of silence, say what it is doing now.
    let lastOutput = Date.now();
    const working = setInterval(() => {
      const quiet = Date.now() - lastOutput;
      if (quiet < quietMs || !child.pid) return;
      void activity(child.pid).catch(() => '').then(doing => {
        if (settled || Date.now() - lastOutput < quietMs) return;
        const minutes = Math.floor(quiet / 60000);
        const message = redactValues(`Ainda em andamento${doing ? `: ${doing}` : ''}. Sem novas linhas há ${minutes ? `${minutes} min` : `${Math.round(quiet / 1000)} s`}.`, secretValues);
        writes = writes.then(() => logStore.append({ channel: 'runner', severity: 'info', code: 'NATIVE_STEP_WORKING', message, ts: new Date().toISOString() })).catch(() => {});
      });
    }, quietMs);
    working.unref();
    // Classify whole lines: a cause split across two reads (e.g. "> Could no" | "t GET …") would match no rule.
    const readers = { stdout: createDiagnosticLineReader(), stderr: createDiagnosticLineReader() };
    // Gradle's "* What went wrong:" body, up to "* Try:", is the cause whatever its wording.
    let gradleCause = false;
    const presenter = createBuildPresenter();
    const show = (stream, items, fallback) => { for (const item of items) blocks.push(item.block ?? stream, item.text, item.severity ?? fallback); };
    const record = (stream, text) => {
      if (/^\s*\* What went wrong:/.test(text)) gradleCause = true;
      else if (/^\s*(?:\* (?:Try|Exception is|Get more help)|BUILD FAILED)/.test(text)) gradleCause = false;
      show(stream, presenter.push(text), gradleCause ? 'error' : undefined);
    };
    // The whole raw output, redacted, for the person who needs more than what is shown; bounded so a runaway build cannot fill the disk.
    let raw = null, rawBytes = 0;
    if (rawPath) { raw = createWriteStream(rawPath, { mode: 0o600 }); raw.on('error', () => { raw = null; }); }
    const keepRaw = line => {
      if (!raw || rawBytes > RAW_LOG_LIMIT_BYTES) return;
      let text = redactValues(line.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''), secretValues);
      if (workspaceRoot) text = text.split(workspaceRoot + path.sep).join('<workspace>/');
      rawBytes += text.length + 1;
      raw.write(rawBytes > RAW_LOG_LIMIT_BYTES ? '... saída cortada aqui (limite de tamanho)\n' : `${text}\n`);
    };
    // The beautifier is a courtesy: if it cannot start or dies, the lines go on unformatted.
    let beautify = null; let beautifyDone = Promise.resolve();
    if (beautifier) {
      try {
        const formatter = spawn(beautifier.file, beautifier.args ?? [], { cwd, env, shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
        const formatted = createDiagnosticLineReader();
        beautify = formatter;
        formatter.stdin.on('error', () => {});
        formatter.stdout.on('data', chunk => { for (const line of formatted.push(chunk)) record('stdout', line); });
        beautifyDone = new Promise(done => {
          const end = () => { if (beautify === formatter) beautify = null; const last = formatted.finish(); if (last) record('stdout', last); done(); };
          formatter.once('error', end); formatter.once('close', end);
        });
      } catch { beautify = null; }
    }
    const handle = (stream, chunk) => {
      tail = (tail + chunk.toString('utf8')).slice(-65536); // classification only; never logged raw
      // One line per call: buildDiagnostics keeps at most 100 lines per call, and a failure's cause comes last.
      const lines = readers[stream].push(chunk);
      // A failing build can print its environment after the cause, pushing it out of the tail: keep the lines that name a failure.
      for (const line of lines) if (causes.length < 65536 && CAUSE_LINE.test(line)) causes += `${line}\n`;
      for (const line of lines) { keepRaw(line); if (beautify) beautify.stdin.write(`${line}\n`); else record(stream, line); }
    };
    // A compiler can print hundreds of megabytes: lines are read in short slices between event loop turns, and the pipes pause while the backlog is large.
    const backlog = []; let backlogBytes = 0; let draining = null;
    const drain = () => draining ??= new Promise(resolve => setImmediate(function slice() {
      for (const started = performance.now(); backlog.length && performance.now() - started < OUTPUT_SLICE_MS;) { const [stream, chunk] = backlog.shift(); backlogBytes -= chunk.length; handle(stream, chunk); }
      if (backlog.length) return setImmediate(slice);
      draining = null; child.stdout.resume(); child.stderr.resume(); resolve();
    }));
    const onOutput = stream => chunk => {
      idle.touch(); lastOutput = Date.now();
      backlog.push([stream, chunk]); backlogBytes += chunk.length;
      if (backlogBytes > OUTPUT_BACKLOG_BYTES) { child.stdout.pause(); child.stderr.pause(); }
      void drain();
    };
    child.stdout.on('data', onOutput('stdout'));
    child.stderr.on('data', onOutput('stderr'));
    child.once('error', error => { clearInterval(working); if (!settled) { settled = true; idle.clear(); reject(new RunnerError('COMMAND_NOT_STARTED', { reason: error.code })); } });
    child.once('close', async code => {
      clearInterval(working); idle.clear(); signal?.removeEventListener('abort', onAbort);
      await drain();
      for (const reader of Object.values(readers)) { const last = reader.finish(); if (last) { keepRaw(last); if (beautify) beautify.stdin.write(`${last}\n`); else record('stdout', last); } }
      if (beautify) {
        const formatter = beautify;
        formatter.stdin.end();
        const limit = setTimeout(() => formatter.kill(), BEAUTIFIER_EXIT_MS);
        await beautifyDone; clearTimeout(limit);
      }
      show('stdout', presenter.finish());
      blocks.flush();
      if (raw) await new Promise(done => raw.end(done));
      await writes;
      if (settled) return;
      settled = true;
      if (signal?.aborted) return reject(signal.reason ?? new RunnerError('SESSION_STOPPED'));
      if (timedOut) return reject(new RunnerError('NATIVE_BUILD_TIMEOUT'));
      resolve({ code, output: `${causes}${tail}` });
    });
  });
}

/** Guarda o fim da saída crua do passo que falhou (segredos redigidos, caminho do workspace encurtado). */
export async function saveStepOutput(sessionRoot, step, output, secretValues, workspaceRoot) {
  if (!sessionRoot || typeof output !== 'string' || !output) return null;
  let text = redactValues(output, secretValues);
  if (workspaceRoot) text = text.split(workspaceRoot + path.sep).join('<workspace>/');
  try {
    const file = await ownedPath(sessionRoot, `native-step-${step}.log`);
    await writeFile(file, text.slice(-65536), { mode: 0o600 });
    return file;
  } catch { return null; }
}

/** Silence after which a step says what it is doing, and how often it says it again. */
export const STEP_QUIET_MS = 30000;
