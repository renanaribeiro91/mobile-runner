// @ts-check
import { open, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAIN_AGENT } from '../domain/token-usage.constants.mjs';
import { CHUNK_BYTES, RUNNER_TOOL } from './claude-transcript.constants.mjs';

/** @typedef {import('../domain/token-usage.mjs').ClaudeRequest} ClaudeRequest */
/** @typedef {{ offset: number, agent: string, requests: Map<string, ClaudeRequest>, answers: string[] }} Read */

const count = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

/** Takes one line. A request is written once per part of its answer, always with the same amounts sent; a gateway may repeat ids, and then the amounts tell the requests apart. @param {Read} read @param {string} line */
function take(read, line) {
  if (line.includes('"tool_result"')) for (const [, id] of line.matchAll(/"tool_use_id":"([^"\\]+)"/g)) read.answers.push(id);
  if (!line.includes('"assistant"')) return;
  let row;
  try { row = JSON.parse(line); } catch { return; }
  const { message } = row;
  if (row.type !== 'assistant' || !message || message.model === '<synthetic>') return;
  const { usage = {} } = message;
  const sent = count(usage.input_tokens) + count(usage.cache_creation_input_tokens), cached = count(usage.cache_read_input_tokens), written = count(usage.output_tokens);
  const key = [row.requestId ?? '', message.id ?? '', sent, cached].join('|');
  let request = read.requests.get(key);
  if (!request) {
    request = { key, agent: read.agent, skill: row.attributionSkill, calls: [], runner: false, reads: read.answers, sent, cached, written, measured: false };
    read.requests.set(key, request);
    read.answers = [];
  }
  request.written = Math.max(request.written, written);
  request.measured = sent + cached > 0;
  for (const part of Array.isArray(message.content) ? message.content : []) {
    if (part.type !== 'tool_use' || request.calls.includes(part.id)) continue;
    request.calls.push(part.id);
    request.runner ||= RUNNER_TOOL.test(part.name);
  }
}

/** Reads what each conversation of Claude Code spent, from the record it keeps on this computer. Only what was written since the last time is read again. */
export function createTranscripts() {
  /** @type {Map<string, Read>} */
  const files = new Map();

  /** The agent a conversation opened says its kind beside its record. @param {string} file */
  const agentOf = async file => path.basename(path.dirname(file)) !== 'subagents' ? MAIN_AGENT
    : await readFile(file.replace(/\.jsonl$/, '.meta.json'), 'utf8').then(text => JSON.parse(text).agentType, () => undefined) || 'Agente';

  /** @param {string} file @param {number} size */
  async function update(file, size) {
    let read = files.get(file);
    if (!read || size < read.offset) { read = { offset: 0, agent: await agentOf(file), requests: new Map(), answers: [] }; files.set(file, read); }
    if (size === read.offset) return read;
    const handle = await open(file, 'r');
    try {
      let rest = Buffer.alloc(0);
      for (let at = read.offset; at < size;) {
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.min(CHUNK_BYTES, size - at)), 0, undefined, at);
        if (!bytesRead) break;
        at += bytesRead;
        const all = Buffer.concat([rest, buffer.subarray(0, bytesRead)]), end = all.lastIndexOf(10) + 1;
        for (const line of all.toString('utf8', 0, end).split('\n')) take(read, line);
        rest = all.subarray(end);
        // A line still being written is read when it ends.
        read.offset += end;
      }
    } finally { await handle.close(); }
    return read;
  }
  /** The records in a folder, of the conversations and of the agents they opened. @param {string} folder @param {(name: string) => boolean} wanted */
  async function recordsIn(folder, wanted) {
    const names = await readdir(folder).catch(() => []);
    const agents = names.filter(name => !name.includes('.') && wanted(name)).map(async name => {
      const inside = path.join(folder, name, 'subagents');
      return (await readdir(inside).catch(() => [])).filter(item => item.endsWith('.jsonl')).map(item => path.join(inside, item));
    });
    return [...names.filter(name => name.endsWith('.jsonl') && wanted(name.slice(0, -6))).map(name => path.join(folder, name)), ...(await Promise.all(agents)).flat()];
  }
  /** @param {string[]} list @param {number} since */
  async function requestsIn(list, since) {
    /** @type {ClaudeRequest[]} */
    const found = [];
    for (const file of list) {
      const info = await stat(file).catch(() => null);
      if (info && info.mtimeMs >= since) found.push(...(await update(file, info.size)).requests.values());
    }
    return found;
  }

  /**
   * The requests of a conversation. A cleared or resumed conversation goes on in another record of the same project, so the calls missing from the first are looked for there.
   * @param {{ configDir: string, conversation: string, calls: string[], since: number }} wanted
   */
  return async function requestsOf({ configDir, conversation, calls, since }) {
    const projects = path.join(configDir, 'projects');
    const folders = await readdir(projects).catch(() => []);
    const homes = (await Promise.all(folders.map(name => stat(path.join(projects, name, `${conversation}.jsonl`)).then(() => path.join(projects, name), () => null)))).filter(home => home !== null);
    const found = (await Promise.all(homes.map(home => recordsIn(home, name => name === conversation).then(list => requestsIn(list, 0))))).flat();
    const seen = new Set(found.flatMap(request => request.calls));
    if (calls.every(id => seen.has(id))) return found;
    return [...found, ...(await Promise.all(homes.map(home => recordsIn(home, name => name !== conversation).then(list => requestsIn(list, since))))).flat()];
  };
}
