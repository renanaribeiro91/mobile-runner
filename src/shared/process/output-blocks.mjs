import { buildDiagnostics } from '../../contexts/build/infrastructure/angular-mfe-web.mjs';

const RANK = { info: 0, warn: 1, error: 2 };
const MAX_BLOCK_LINES = 300;
const TICK_MS = 100;

/** A delivered value that spans lines (a certificate, a key) is also hidden line by line: its lines may reach the output in separate reads, even in separate blocks. */
const redactable = (/** @type {string[]} */ values) => [...new Set(values.flatMap(value => value.includes('\n') ? [value, ...value.split(/\r?\n/).filter(piece => piece.trim().length >= 4)] : [value]))].sort((a, b) => b.length - a.length);

/**
 * Groups what a process prints into blocks: consecutive lines of one stream that arrive close together are one event.
 * Lines are kept in order and verbatim; a block takes the highest severity a generic rule gave one of its lines.
 * An identical block right after another is held and counted instead of repeated. Each block carries `ts`, the time its first line arrived
 * (not the time it is released), so it sorts with the console and network events around it.
 * Its own timer runs only while a block is open or held, so a process that prints nothing wakes nothing; `flush()` ends it.
 */
export function createOutputBlocks({ emit, secretValues: delivered = [], workspace = '', windowMs = 200, holdMs = 1000, now = Date.now, stamp = at => new Date(at).toISOString() }) {
  const secretValues = redactable(delivered);
  let open = null;
  let held = null;
  let timer;
  const arm = () => {
    if (timer || (!open && !held)) return;
    timer = setTimeout(() => { timer = undefined; api.tick(); arm(); }, TICK_MS);
    timer.unref?.();
  };
  const release = () => { if (held) { const { lines, severity, count, ts } = held; held = null; emit({ lines, severity, count, ts }); } };
  const close = () => {
    if (!open) return;
    const block = open; open = null;
    const signature = `${block.severity}\n${block.lines.join('\n')}`;
    if (held?.signature === signature) { held.count++; held.at = now(); return; }
    release();
    held = { signature, lines: block.lines, severity: block.severity, count: 1, at: now(), ts: block.ts };
  };
  const api = {
    /** `fallback` is the severity of lines no rule recognizes (a block already known to be a failure's cause). */
    push(stream, text, fallback) {
      const { lines } = buildDiagnostics(text, secretValues, workspace, fallback ?? 'info');
      if (!lines.length) return;
      if (open && (open.stream !== stream || now() - open.at > windowMs || open.lines.length >= MAX_BLOCK_LINES)) close();
      open ??= { stream, lines: [], severity: 'info', at: now(), ts: stamp(now()) };
      for (const item of lines) {
        open.lines.push(item.message);
        if (RANK[item.severity] > RANK[open.severity]) open.severity = item.severity;
      }
      open.at = now();
      arm();
    },
    tick() {
      if (open && now() - open.at >= windowMs) close();
      if (held && !open && now() - held.at >= holdMs) release();
    },
    flush() { clearTimeout(timer); timer = undefined; close(); release(); },
  };
  return api;
}
