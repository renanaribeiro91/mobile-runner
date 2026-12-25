// Crosses the catalog of actions (one table row per label, IPC channel, MCP tool or device op) with the tests and lists what no test names.
// Usage: node scripts/verification/action-coverage.mjs [catalog.md] [--strict] [--json]
// A row is covered when a test names one of its keys: the quoted label (UI), the channel it calls, the MCP tool, or the op. A key shared by many rows
// (for example `device.operate`) never counts alone; a row without a key of its own needs an entry in tests/support/action-coverage.json naming a test file and the text it contains there.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEST_DIRS = ['tests/unit', 'tests/ui', 'tests/integration', 'tests/contracts'];
const SHARED = new Set(['device.operate', 'device.act', 'device.observe', 'device.view']);
const FILE_LIKE = /\.(?:tsx?|mjs|cjs|json|md)$/;

/** @param {string} text @returns {{ id: string, screen: string, label: string, fires: string, platforms: string, at: string, effect: string }[]} */
export function parseCatalog(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
    if (cells.length < 7 || !/^[AMO]\d{3}$/.test(cells[0])) continue;
    const [id, screen, label, fires, platforms, at, effect] = cells;
    rows.push({ id, screen, label, fires, platforms, at, effect });
  }
  return rows;
}

/** The names a test would use for this row, most specific first. */
export function keysOf(row) {
  const keys = [];
  // A placeholder in the label (<sessão>, N, M) is whatever the screen fills in: the fixed words before it are what a test can name.
  const quoted = [...row.label.matchAll(/"([^"]{2,})"/g)].map(match => match[1].split(/<| N\b|\(N\)/)[0].replace(/[:\s]+$/, '')).filter(value => value.length >= 2);
  if (row.id.startsWith('A')) keys.push(...quoted.map(value => ({ kind: 'label', value })));
  for (const match of row.fires.matchAll(/\b([a-z]+(?:\.[a-z_]+)+)\b/g)) if (!FILE_LIKE.test(match[1]) && !SHARED.has(match[1])) keys.push({ kind: 'channel', value: match[1] });
  const tool = row.screen.replace(/\s*\(.*\)$/, '');
  if (row.id.startsWith('M') && /^[a-z]+(?:_[a-z]+)+$/.test(tool)) {
    const words = row.label.replace(/\(.*$/, '').trim().split(/\s+/);
    const op = row.label.startsWith('(tool)') ? '' : words[0] === 'press' && words.length > 2 ? words.at(-1) : words[0];
    keys.push(op ? { kind: 'tool-op', value: tool, op } : { kind: 'tool', value: tool });
  }
  if (row.id.startsWith('O')) {
    const op = row.label.split(/[ (]/)[0];
    keys.push({ kind: 'op', value: op });
  }
  return keys;
}

async function walk(dir, pattern = /\.(?:mjs|cjs|ts|tsx)$/) {
  const found = [];
  for (const entry of await readdir(path.join(repo, dir), { withFileTypes: true }).catch(() => [])) {
    if (entry.name === 'evidence' || entry.name === 'node_modules') continue;
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await walk(relative, pattern));
    else if (pattern.test(entry.name) && !/^capture-/.test(entry.name)) found.push(relative);
  }
  return found;
}

/** @param {{ kind: string, value: string, op?: string }} key @param {Map<string, string>} corpus @returns {string | null} the test file that names it */
function foundIn(key, corpus) {
  for (const [file, text] of corpus) {
    if (key.kind === 'label' && !file.startsWith('tests/ui/')) continue;
    if (key.kind === 'label' ? text.toLowerCase().includes(key.value.toLowerCase())
      : key.kind === 'tool-op' ? text.includes(key.value) && text.includes(key.op)
      : text.includes(key.value)) return file;
  }
  return null;
}

/** Files of the window with more click/change/submit/select handlers than catalog rows pointing at them: handlers the catalog does not know. Files nobody imports are not part of the window. */
export async function unmappedHandlers(rows, root = repo) {
  const files = (await walk('ui/src', /\.tsx?$/)).filter(file => file.endsWith('.tsx'));
  const texts = new Map(await Promise.all(files.map(async file => [file, await readFile(path.join(root, file), 'utf8')])));
  const imported = file => [...texts].some(([other, text]) => other !== file && text.includes(`/${path.basename(file, '.tsx')}'`));
  const found = [];
  for (const [file, text] of texts) {
    const handlers = (text.match(/\bon(?:Click|Change|Submit|Select)=/g) ?? []).length;
    if (!handlers || !imported(file) && !/main\.tsx$/.test(file)) continue;
    const known = rows.filter(row => row.id.startsWith('A') && row.at.startsWith(`${file}:`)).length;
    if (handlers > known) found.push({ file, handlers, known });
  }
  return found;
}

export async function coverage(catalogText, { corpus, mapping = {} } = {}) {
  const files = corpus ?? new Map(await Promise.all((await Promise.all(TEST_DIRS.map(dir => walk(dir)))).flat().map(async file => [file, await readFile(path.join(repo, file), 'utf8')])));
  const rows = parseCatalog(catalogText);
  return rows.map(row => {
    const mapped = mapping[row.id];
    if (mapped) {
      const text = files.get(mapped.file);
      return { ...row, covered: Boolean(text?.includes(mapped.needle)), by: mapped.file, why: text?.includes(mapped.needle) ? 'mapa' : 'mapa sem o texto' };
    }
    for (const key of keysOf(row)) { const file = foundIn(key, files); if (file) return { ...row, covered: true, by: file, why: `${key.kind}: ${key.value}` }; }
    return { ...row, covered: false, by: null, why: keysOf(row).length ? 'nenhum teste cita as chaves' : 'sem chave própria' };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
  const catalog = path.resolve(args[0] ?? path.join(repo, '.godmode/runs/finalizar/acoes.md'));
  const mapping = JSON.parse(await readFile(path.join(repo, 'tests/support/action-coverage.json'), 'utf8').catch(() => '{}'));
  const result = await coverage(await readFile(catalog, 'utf8'), { mapping });
  const missing = result.filter(row => !row.covered);
  const unmapped = await unmappedHandlers(result);
  if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify({ total: result.length, missing, unmapped }, null, 2)}\n`);
  else {
    process.stdout.write(`${result.length - missing.length}/${result.length} ações com teste; ${missing.length} sem teste\n`);
    for (const row of missing) process.stdout.write(`${row.id}\t${row.screen}\t${row.label}\t${row.at}\t${row.why}\n`);
    for (const item of unmapped) process.stdout.write(`handler fora do catálogo\t${item.file}\t${item.handlers} na fonte, ${item.known} no catálogo\n`);
  }
  if (process.argv.includes('--strict') && (missing.length || unmapped.length)) process.exitCode = 1;
}
