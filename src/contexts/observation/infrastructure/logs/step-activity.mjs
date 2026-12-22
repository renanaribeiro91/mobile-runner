// @ts-check
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from '../../../../shared/process/child.mjs';

const run = promisify(execFile);
const MB = 1024 ** 2;
const INTERPRETERS = new Set(['ruby', 'node', 'python', 'python3', 'sh', 'bash', 'zsh', 'java']);

/** Every command of a process group, as `ps` prints it, leaves (processes no other one started) last. Empty where groups do not exist. */
async function groupCommands(groupId) {
  if (process.platform === 'win32') return [];
  const { stdout } = await run('ps', ['-axo', 'pid=,ppid=,pgid=,args='], { encoding: 'utf8', timeout: 5000, maxBuffer: 8 * MB });
  const rows = stdout.split('\n').map(line => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line)).filter(match => match && Number(match[3]) === groupId)
    .map(match => ({ pid: Number(match?.[1]), ppid: Number(match?.[2]), args: match?.[4] ?? '' }));
  const parents = new Set(rows.map(row => row.ppid));
  return [...rows.filter(row => parents.has(row.pid)), ...rows.filter(row => !parents.has(row.pid))].map(row => row.args);
}

/** The program and its subcommand ("pod install", "xcodebuild"): never its other arguments, which may carry values. */
export function programOf(command) {
  const words = command.trim().split(/\s+/);
  let index = INTERPRETERS.has(path.basename(words[0] ?? '')) && words[1] && !words[1].startsWith('-') ? 1 : 0;
  const program = path.basename(words[index] ?? '');
  const sub = words.slice(index + 1).find(word => !word.startsWith('-'));
  return sub && /^[a-z][\w:-]{0,30}$/i.test(sub) ? `${program} ${sub}` : program;
}

/** A curl or wget download in a command: the file it names, the host and where it writes. Null when the command is not one. */
export function downloadOf(command) {
  if (!/(?:^|\/)(?:curl|wget)(?:\s|$)/.test(command)) return null;
  const address = command.match(/https?:\/\/[^\s'"]+/)?.[0];
  if (!address) return null;
  let url;
  try { url = new URL(address); } catch { return null; }
  const name = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '');
  const output = command.match(/\s(?:-o|--output|-O)\s+(\S+)/)?.[1] ?? null;
  return { url: `${url.origin}${url.pathname}`, file: name || url.hostname, host: url.hostname, output };
}

/**
 * The size the server announces, asked with the system curl: the same program, proxy and certificates as the download,
 * so a corporate network that re-signs TLS answers it too (Node's own fetch refuses that chain). Null when unsaid.
 */
async function headSize(url) {
  const { stdout } = await run('curl', ['-sIL', '--max-time', '8', url], { encoding: 'utf8', timeout: 10000 });
  const bytes = Number([...stdout.matchAll(/^content-length:\s*(\d+)/gim)].at(-1)?.[1]);
  return bytes > 0 ? bytes : null;
}

const totals = new Map();
/** Asked once per address, so a long download does not ask its server again every half minute. */
function totalOf(url, ask = headSize) {
  if (!totals.has(url)) totals.set(url, ask(url).catch(() => null));
  return totals.get(url);
}

const sizeText = bytes => `${(bytes / MB).toLocaleString('pt-BR', { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 })} MB`;

/**
 * What a step that has been quiet is doing, in the person's words: a download with how much of it arrived (and the
 * percentage when the server tells the size), else the program running. '' when nothing can be read.
 */
export async function stepActivity(groupId, { list = groupCommands, ask = headSize, size = file => stat(file).then(info => info.size) } = {}) {
  const commands = await list(groupId).catch(() => []);
  for (const command of commands) {
    const download = downloadOf(command);
    if (!download) continue;
    const [arrived, total] = await Promise.all([download.output ? size(download.output).catch(() => null) : null, totalOf(download.url, ask)]);
    const amount = arrived === null ? '' : total ? ` (${sizeText(arrived)} de ${sizeText(total)}, ${Math.min(99, Math.floor((arrived / total) * 100))}%)` : ` (${sizeText(arrived)} até agora)`;
    return `baixando ${download.file} de ${download.host}${amount}`;
  }
  const last = commands.at(-1);
  return last ? `rodando ${programOf(last)}` : '';
}
