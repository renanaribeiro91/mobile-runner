import { spawn } from '../child/child.mjs';
import { StringDecoder } from 'node:string_decoder';
import { killTree } from '../../termination/kill-tree.mjs';
import { createIdleDeadline } from './idle-deadline.mjs';
import { LONG_OPERATION_CEILING_MS } from './idle-deadline.constants.mjs';
import { BUDGET_BYTES } from './run-idle.constants.mjs';

/** The end of what a stream printed, within a byte budget: a list of pieces (nothing is copied per chunk), the oldest dropped first, `truncated` once anything was. */
function tailOf(budget) {
  /** @type {{ text: string, bytes: number }[]} */
  const pieces = [];
  let total = 0, truncated = false;
  return {
    add(/** @type {string} */ text) {
      if (!text) return;
      let bytes = Buffer.byteLength(text);
      if (bytes > budget) { text = Buffer.from(text).subarray(bytes - budget).toString('utf8').replace(/^�+/, ''); bytes = Buffer.byteLength(text); truncated = true; }
      pieces.push({ text, bytes }); total += bytes;
      while (total > budget && pieces.length > 1) { total -= /** @type {any} */ (pieces.shift()).bytes; truncated = true; }
    },
    text: () => pieces.map(piece => piece.text).join(''),
    truncated: () => truncated,
  };
}

/**
 * Runs a program with no limit on how long it takes while it keeps writing to stdout or stderr: only `idleMs` of silence kills it, and so does the
 * generous total `ceilingMs` (a process that prints forever must still end).
 * Resolves `{ stdout, stderr, truncated }`; rejects with the exit code, the last stderr, `idle: true` when the silence ended it and `ceiling: true` when the total did.
 * `truncated` is true when the output went over the byte budget and only its end was kept.
 * @param {string} file @param {string[]} args @param {{ cwd?: string, env?: Record<string, string | undefined>, signal?: AbortSignal, idleMs: number, ceilingMs?: number, onOutput?: (text: string) => void }} options
 */
export function runIdle(file, args, { cwd, env, signal, idleMs, ceilingMs = LONG_OPERATION_CEILING_MS, onOutput }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(file, args, { cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let idled = false, ceilinged = false;
    const out = tailOf(BUDGET_BYTES), err = tailOf(BUDGET_BYTES);
    const kill = () => { if (child.pid) void killTree(child.pid).catch(() => {}); };
    const idle = createIdleDeadline(idleMs, () => { idled = true; kill(); }, { ceilingMs, onCeiling: () => { ceilinged = true; kill(); } });
    const outDecoder = new StringDecoder('utf8'), errDecoder = new StringDecoder('utf8');
    child.stdout.on('data', chunk => { idle.touch(); const text = outDecoder.write(chunk); out.add(text); if (text) onOutput?.(text); });
    child.stderr.on('data', chunk => { idle.touch(); err.add(errDecoder.write(chunk)); });
    const onAbort = () => kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    const end = () => { idle.clear(); signal?.removeEventListener('abort', onAbort); out.add(outDecoder.end()); err.add(errDecoder.end()); };
    child.once('error', error => { end(); reject(Object.assign(error, { stderr: err.text(), idle: false, ceiling: false })); });
    child.once('close', code => {
      end();
      const truncated = out.truncated() || err.truncated();
      if (code === 0 && !idled && !ceilinged) resolve({ stdout: out.text(), stderr: err.text(), truncated });
      else reject(Object.assign(new Error(idled ? 'IDLE_TIMEOUT' : ceilinged ? 'CEILING_TIMEOUT' : `exit ${code}`), { code, stderr: err.text(), stdout: out.text(), truncated, idle: idled, ceiling: ceilinged, killed: idled || ceilinged || signal?.aborted === true }));
    });
  });
}
