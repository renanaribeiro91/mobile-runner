/** What a body or a value is, and how to show it indented like the {} button of DevTools. Pure functions: the window calls them only when the person opens the block. */
export type Shape = 'json' | 'xml' | 'html' | 'css' | 'js' | 'form' | 'base64' | 'text';

/** Above this a block opens as it came and formatting is one click away (cheap to scroll past, never a frozen window). */
export const FORMAT_LIMIT = 200 * 1024;
/** Above this there is no formatting: the original is the only view. */
export const FORMAT_MAX = 2 * 1024 * 1024;

const BASE64 = /^[A-Za-z0-9+/_-]{40,}={0,2}$/;
const FORM = /^[^\s=&?#]+=[^\s&]*(?:&[^\s=&]+=[^\s&]*)*$/;

export function shapeOf(text: string, contentType = ''): Shape {
  const type = contentType.toLowerCase();
  if (/json/.test(type)) return 'json';
  if (/html/.test(type)) return 'html';
  if (/xml/.test(type)) return 'xml';
  if (/css/.test(type)) return 'css';
  if (/javascript|ecmascript/.test(type)) return 'js';
  if (/x-www-form-urlencoded/.test(type)) return 'form';
  const head = text.trimStart(), tail = text.trimEnd();
  if ((head[0] === '{' && tail.endsWith('}')) || (head[0] === '[' && tail.endsWith(']'))) return text.length <= FORMAT_LIMIT && validJson(text) ? 'json' : 'text';
  if (/^<!doctype html|^<html[\s>]/i.test(head)) return 'html';
  if (head[0] === '<' && tail.endsWith('>')) return 'xml';
  if (text.length <= FORMAT_MAX && BASE64.test(tail)) return 'base64';
  if (text.length <= FORMAT_LIMIT && FORM.test(tail)) return 'form';
  return 'text';
}

function validJson(text: string) { try { JSON.parse(text); return true; } catch { return false; } }

/** Decoded name and value pairs of a query string or a form body. */
export function pairs(text: string): [string, string][] {
  const decode = (part: string) => { const spaced = part.replace(/\+/g, ' '); try { return decodeURIComponent(spaced); } catch { return spaced; } };
  return text.replace(/^[?#]/, '').split('&').filter(Boolean).map(part => { const at = part.indexOf('='); return at < 0 ? [decode(part), ''] : [decode(part.slice(0, at)), decode(part.slice(at + 1))]; });
}

export const queryOf = (url: string): [string, string][] => { const at = url.indexOf('?'); return at < 0 ? [] : pairs(url.slice(at + 1).split('#')[0]); };

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Markup indented one tag per line; a tag holding only a short text stays on one line. Not a validator: text it cannot read is left as it is. */
export function beautifyMarkup(text: string, html: boolean) {
  const tokens = text.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]+>|[^<]+/g) ?? [];
  const lines: string[] = [];
  let depth = 0;
  const pad = () => '  '.repeat(Math.max(0, depth));
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at];
    if (token[0] !== '<') { const value = token.trim(); if (value) lines.push(pad() + value.replace(/\s+/g, ' ')); continue; }
    if (token.startsWith('</')) { depth--; lines.push(pad() + token); continue; }
    const name = /^<([A-Za-z][^\s/>]*)/.exec(token)?.[1]?.toLowerCase();
    const alone = /\/>$/.test(token) || token.startsWith('<!') || token.startsWith('<?') || (html && name !== undefined && VOID.has(name));
    if (alone) { lines.push(pad() + token); continue; }
    const body = tokens[at + 1], close = tokens[at + 2];
    if (body && body[0] !== '<' && close?.startsWith('</') && body.trim().length <= 120 && !body.includes('\n')) { lines.push(pad() + token + body.trim() + close); at += 2; continue; }
    lines.push(pad() + token); depth++;
  }
  return lines.join('\n');
}

/** Minified CSS or JavaScript, one statement per line and blocks indented. A character scanner (strings, comments and parentheses respected), not a parser: regular expressions with quotes inside are the known limit. */
export function beautifyCode(text: string, css: boolean) {
  let out = '', depth = 0, paren = 0;
  const indent = () => '\n' + '  '.repeat(Math.max(0, depth));
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (c === '"' || c === "'" || c === '`') { let j = i + 1; while (j < text.length && text[j] !== c) { if (text[j] === '\\') j++; j++; } out += text.slice(i, j + 1); i = j; continue; }
    if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); const stop = end < 0 ? text.length : end + 2; out += text.slice(i, stop); i = stop - 1; continue; }
    if (c === '/' && next === '/' && !css && text[i - 1] !== ':') { const end = text.indexOf('\n', i); const stop = end < 0 ? text.length : end; out += text.slice(i, stop); i = stop - 1; continue; }
    if (c === '(' ) paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    if (c === '{' && !paren) { if (text[i + 1] === '}') { out += '{}'; i++; continue; } depth++; out = out.trimEnd() + ' {' + indent(); continue; }
    if (c === '}' && !paren) { depth--; out = out.trimEnd() + indent() + '}'; if (text[i + 1] !== ';' && text[i + 1] !== ',' && text[i + 1] !== ')') out += indent(); continue; }
    if (c === ';' && !paren) { out += ';' + indent(); continue; }
    if (c === '\n' || c === '\r' || c === '\t') { out += ' '; continue; }
    if (c === ' ' && (out.endsWith(' ') || out.endsWith('\n') || out.endsWith('  '))) continue;
    out += c;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Already readable code has many short lines: only text that is mostly one long line is worth indenting. */
export const looksMinified = (text: string) => text.length / (text.split('\n').length) > 160;

export function base64Info(text: string): { bytes: number; decoded: string | null } {
  const clean = text.trim().replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(clean.padEnd(Math.ceil(clean.length / 4) * 4, '='));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Control characters other than whitespace mean it was not text.
    return { bytes: bytes.length, decoded: /[\u0000-\u0008\u000e-\u001f]/.test(decoded) ? null : decoded };
  } catch { return { bytes: Math.floor(text.trim().length * 3 / 4), decoded: null }; }
}

/** The text a shape shows when formatted (the same text Copy takes while that view is on). Null: this shape has no text form (a table, an undecodable value). */
export function formattedText(text: string, shape: Shape): string | null {
  switch (shape) {
    case 'json': try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
    case 'xml': return beautifyMarkup(text, false);
    case 'html': return beautifyMarkup(text, true);
    case 'css': return looksMinified(text) ? beautifyCode(text, true) : text;
    case 'js': return looksMinified(text) ? beautifyCode(text, false) : text;
    case 'form': return pairs(text).map(([name, value]) => `${name}: ${value}`).join('\n');
    case 'base64': return base64Info(text).decoded;
    default: return null;
  }
}

/** Where the JSON that opens at `start` closes, by bracket depth outside strings; -1 when it never closes. */
function closingOf(text: string, start: number) {
  let depth = 0, quoted = false;
  for (let at = start; at < text.length; at++) {
    const char = text[at];
    if (quoted) { if (char === '\\') at++; else if (char === '"') quoted = false; continue; }
    if (char === '"') quoted = true;
    else if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) return at;
  }
  return -1;
}

/** Failed tries per text: each one scans forward once, so a line full of stray brackets stays a few passes over it, never a frozen list. */
const JSON_TRIES = 16;
/** Objects pulled out of one line; past this the rest stays text, so the detail opens at once. */
const JSON_OBJECTS = 50;

/**
 * A console line that carries objects already turned into text ("request https://… {…} {…}", "evento: {…}") as its pieces, the objects parsed so the
 * Logs show them as a tree like any logged object; null when the text holds no object or array.
 */
export function jsonParts(text: string): (string | object)[] | null {
  if (text.length > FORMAT_LIMIT) return null;
  const parts: (string | object)[] = [];
  let from = 0, tries = 0;
  for (let at = 0, found = 0; at < text.length && tries < JSON_TRIES && found < JSON_OBJECTS; at++) {
    const char = text[at];
    if ((char !== '{' && char !== '[') || (at > 0 && !/[\s:=(,]/.test(text[at - 1]))) continue;
    const end = closingOf(text, at);
    if (end < 0) break;
    let value: unknown;
    try { value = JSON.parse(text.slice(at, end + 1)); } catch { tries++; continue; }
    if (value === null || typeof value !== 'object') continue;
    const before = text.slice(from, at).trim();
    if (before) parts.push(before);
    parts.push(value); found++;
    from = end + 1; at = end;
  }
  if (from === 0) return null;
  const rest = text.slice(from).trim();
  if (rest) parts.push(rest);
  return parts;
}
