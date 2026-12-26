import { createWriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { spawn } from '../../../../shared/process/execution/child/child.mjs';
import { createOutputBlocks } from '../../../../shared/process/execution/output/output-blocks.mjs';
import { createDiagnosticLineReader } from '../../../../shared/text/diagnostics/build-diagnostics.mjs';
import { redactValues } from '../../../../shared/text/secrets/sanitize.mjs';
import { createBuildPresenter } from '../../../observation/domain/logs/build/build-log.mjs';
import { CAUSE_LINE, CLASSIFIED_CHARS, RAW_LOG_LIMIT_BYTES, BEAUTIFIER_EXIT_MS } from './step-output.constants.mjs';
import { ANSI } from '../../../observation/domain/logs/build/build-log.constants.mjs';

function shareable(text, secretValues, workspaceRoot) {
  const clean = redactValues(text, secretValues);
  return workspaceRoot ? clean.split(workspaceRoot + path.sep).join('<workspace>/') : clean;
}

/** The whole output of the tool, redacted, for the person who needs more than what is shown; bounded so a runaway build cannot fill the disk. */
function createRawLog(file, { secretValues, workspaceRoot }) {
  let stream = null, bytes = 0;
  if (file) { stream = createWriteStream(file, { mode: 0o600 }); stream.on('error', () => { stream = null; }); }
  return {
    keep(line) {
      if (!stream || bytes > RAW_LOG_LIMIT_BYTES) return;
      const text = shareable(line.replace(ANSI, ''), secretValues, workspaceRoot);
      bytes += text.length + 1;
      stream.write(bytes > RAW_LOG_LIMIT_BYTES ? '... saída cortada aqui (limite de tamanho)\n' : `${text}\n`);
    },
    close: () => stream ? new Promise(done => stream.end(done)) : undefined,
  };
}

/** Passes the lines through a program that formats them. It is a courtesy: if it cannot start or dies, `write` says so and the lines go on unformatted. */
function createFormatter(beautifier, { cwd, env, onLine }) {
  let child = null, ended = Promise.resolve();
  if (beautifier) {
    try {
      const started = child = spawn(beautifier.file, beautifier.args ?? [], { cwd, env, shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
      const reader = createDiagnosticLineReader();
      started.stdin.on('error', () => {});
      started.stdout.on('data', chunk => { for (const line of reader.push(chunk)) onLine(line); });
      ended = new Promise(done => {
        const end = () => { child = null; const last = reader.finish(); if (last) onLine(last); done(); };
        started.once('error', end); started.once('close', end);
      });
    } catch { child = null; }
  }
  return {
    write(line) { child?.stdin.write(`${line}\n`); return child !== null; },
    async close() {
      if (!child) return;
      const running = child, limit = setTimeout(() => running.kill(), BEAUTIFIER_EXIT_MS);
      running.stdin.end();
      await ended;
      clearTimeout(limit);
    },
  };
}

/** What a tool prints, on its way to the session's log, to the raw file and to the text its failure is read from (never logged raw). */
export function createStepOutput({ append, beautifier, cwd, env, rawPath, secretValues, workspaceRoot }) {
  // Whole lines are classified: a cause split across two reads (e.g. "> Could no" | "t GET …") would match no rule.
  const readers = { stdout: createDiagnosticLineReader(), stderr: createDiagnosticLineReader() };
  const blocks = createOutputBlocks({ secretValues, workspace: workspaceRoot, emit: block => append({ channel: 'build', code: 'NATIVE_BUILD_DIAGNOSTIC', source: 'Compilação do app', ...block }) });
  const presenter = createBuildPresenter();
  const raw = createRawLog(rawPath, { secretValues, workspaceRoot });
  const formatter = createFormatter(beautifier, { cwd, env, onLine: line => record('stdout', line) });
  let tail = '', causes = '', gradleCause = false;

  const show = (stream, items, fallback) => { for (const item of items) blocks.push(item.block ?? stream, item.text, item.severity ?? fallback); };
  function record(stream, line) {
    // Gradle's "* What went wrong:" body, up to "* Try:", is the cause whatever its wording.
    if (/^\s*\* What went wrong:/.test(line)) gradleCause = true;
    else if (/^\s*(?:\* (?:Try|Exception is|Get more help)|BUILD FAILED)/.test(line)) gradleCause = false;
    show(stream, presenter.push(line), gradleCause ? 'error' : undefined);
  }
  function pass(stream, line) {
    raw.keep(line);
    if (!formatter.write(line)) record(stream, line);
  }

  return {
    read(stream, chunk) {
      tail = (tail + chunk.toString('utf8')).slice(-CLASSIFIED_CHARS);
      for (const line of readers[stream].push(chunk)) {
        // A failing build can print its environment after the cause, pushing it out of the tail: keep the lines that name a failure.
        if (causes.length < CLASSIFIED_CHARS && CAUSE_LINE.test(line)) causes += `${line}\n`;
        pass(stream, line);
      }
    },
    async close() {
      for (const reader of Object.values(readers)) { const last = reader.finish(); if (last) pass('stdout', last); }
      await formatter.close();
      show('stdout', presenter.finish());
      blocks.flush();
      await raw.close();
    },
    text: () => `${causes}${tail}`,
  };
}

/** Keeps the end of what the failed step printed (secrets redacted, the workspace path shortened). */
export async function saveStepOutput(sessionRoot, step, output, secretValues, workspaceRoot) {
  if (!sessionRoot || typeof output !== 'string' || !output) return null;
  try {
    const file = await ownedPath(sessionRoot, `native-step-${step}.log`);
    await writeFile(file, shareable(output, secretValues, workspaceRoot).slice(-CLASSIFIED_CHARS), { mode: 0o600 });
    return file;
  } catch { return null; }
}
