import { readFile, stat } from 'node:fs/promises';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';

// dotenv's own pattern: a quoted value may span lines when its closing quote exists, a trailing `# comment` is cut, an unclosed quote is plain text of its line.
const ENTRY = /^[ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*=[ \t]*('(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`|[^#\r\n]*)[^\r\n]*$/gm;

/** Same reading as dotenv for the keys and certificates that span lines, and `\n` inside double quotes is a line break. */
export function parseEnvText(text) {
  const values = {};
  for (const [, key, raw] of text.replace(/\r\n?/g, '\n').matchAll(ENTRY)) {
    const quote = /^["'`]/.exec(raw)?.[0];
    let value = quote ? raw.slice(1, -1) : raw.trim();
    if (quote === '"') value = value.replace(/\\n/g, '\n');
    // A null byte would reach spawn, whose error message echoes the value.
    if (value && !value.includes('\0')) values[key] = value;
  }
  return values;
}

/** One `KEY=value` line that parseEnvText reads back unchanged: a literal `\\n` stays literal, a real line break survives. */
export function envLine(key, value) {
  if (!/[\s#"'`\\=]/.test(value)) return `${key}=${value}`;
  if (!/['\n]/.test(value)) return `${key}='${value}'`;
  if (!/["\\]/.test(value)) return `${key}="${value.replace(/\n/g, '\\n')}"`;
  if (!value.includes('`')) return `${key}=\`${value}\``;
  return null;
}

/** A .env the person chose: read once, at most 1 MB, values never copied elsewhere than the vault. */
export async function readEnvFile(file) {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size > 1024 * 1024) throw new RunnerError('ENV_FILE_INVALID');
  return parseEnvText(await readFile(file, 'utf8'));
}
