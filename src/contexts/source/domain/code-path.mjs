// @ts-check
// How one file leads to the next, read from its text: what a method calls, which import that is, which address a call goes to. Pure: no IO.

const escaped = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NOT_METHODS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'constructor', 'super', 'await', 'typeof', 'new']);
const lineAt = (/** @type {string} */ source, /** @type {number} */ at) => source.slice(0, at).split('\n').length;

/** Where the bracket opened at `from` closes; strings are skipped, so a bracket inside one does not count. @param {string} source @param {number} from */
function closing(source, from) {
  const open = source[from], close = open === '{' ? '}' : ')';
  let depth = 0;
  for (let at = from; at < source.length; at++) {
    const char = source[at];
    if (char === '"' || char === "'") { for (at++; at < source.length && source[at] !== char && source[at] !== '\n'; at++) if (source[at] === '\\') at++; }
    else if (char === '/' && source[at + 1] === '/') { while (at < source.length && source[at] !== '\n') at++; }
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return at;
  }
  return source.length;
}

/** @typedef {{ name?: string, from: number, to: number }} Piece a part of a file, by position */

/** The methods and functions of a file, each with where its body starts and ends. @param {string} source @returns {(Piece & { name: string })[]} */
export function methodsOf(source) {
  const found = [];
  const head = /(?:^|[\n;{}])[ \t]*(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|static|override|async|readonly|get|set)\s+)*(?:function\s*\*?\s+)?(?:(?:const|let)\s+)?([\w$]+)\s*(?:=\s*(?:async\s*)?)?(?:<[^>\n]*>\s*)?\(/g;
  for (let match = head.exec(source); match; match = head.exec(source)) {
    if (NOT_METHODS.has(match[1])) continue;
    const params = closing(source, head.lastIndex - 1);
    const body = /^\)\s*(?::\s*[^;{}=]+)?\s*(?:=>\s*)?(\{)?/.exec(source.slice(params, params + 400));
    if (!body || (!body[1] && !body[0].includes('=>'))) continue;
    const start = params + body[0].length - (body[1] ? 1 : 0);
    const to = body[1] ? closing(source, start) : source.indexOf('\n', start) < 0 ? source.length : source.indexOf('\n', start);
    found.push({ name: match[1], from: match.index + match[0].indexOf(match[1]), to });
  }
  return found;
}

/** The innermost method a line is in. @param {string} source @param {number} line */
export function methodAt(source, line) {
  return methodsOf(source).filter(method => lineAt(source, method.from) <= line && lineAt(source, method.to) >= line).sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]?.name;
}

/** The named methods plus the ones of the same file they call; nothing when none of them is there; the whole file when none is asked for. @param {string} source @param {string[] | undefined} names @returns {Piece[]} */
export function piecesFor(source, names) {
  const methods = methodsOf(source);
  /** @type {Set<string>} */
  const wanted = new Set();
  const add = (/** @type {string} */ name) => {
    if (wanted.has(name)) return;
    const own = methods.filter(method => method.name === name);
    if (!own.length) return;
    wanted.add(name);
    for (const method of own) for (const [, called] of source.slice(method.from + name.length, method.to).matchAll(/(?:\bthis\s*\.\s*|[^.\w$])([\w$]+)\s*\(/g)) add(called);
  };
  for (const name of names ?? []) add(name);
  return names ? methods.filter(method => wanted.has(method.name)) : [{ from: 0, to: source.length }];
}

/** The class this one takes its other methods from. @param {string} source */
export const baseClass = source => /\bclass\s+[\w$]+(?:<[^>{]*>)?\s+extends\s+([\w$]+)/.exec(source)?.[1];

/** The part of a file that runs when an action is sent to the store: the effect or the saga that listens for it, not the ones that send it. @param {string} source @param {string} action @returns {Piece[]} */
export function listenersOf(source, action) {
  const heard = new RegExp(`\\b(?:ofType|take|takeLatest|takeEvery|takeLeading)\\s*(?:<[^(]*>)?\\(`, 'g');
  return [...source.matchAll(heard)].flatMap(match => {
    const open = match.index + match[0].length - 1;
    if (!new RegExp(`(?<![\\w$.])${escaped(action)}(?![\\w$])`).test(source.slice(open, closing(source, open)))) return [];
    const effect = source.lastIndexOf('createEffect(', match.index), end = effect < 0 ? -1 : closing(source, effect + 'createEffect'.length);
    return [end > match.index ? { from: effect, to: end } : { from: match.index, to: closing(source, open) }];
  });
}

/** The names a file brings from others. @param {string} source */
export function importedNames(source) {
  const names = new Set();
  for (const [, clause] of source.matchAll(/\bimport\s+(?!type\b)([^'";]+?)\s+from\s*['"]/g)) {
    for (const part of clause.replace(/[{}]/g, ',').split(',')) { const name = /([\w$]+)\s*$/.exec(part.replace(/\btype\s+/, ''))?.[1]; if (name) names.add(name); }
  }
  return [...names];
}

/**
 * What a piece of a file uses from other files: the name and, when it is a service held in a field, the methods called on it. `actions` are what it sends to a store.
 * @param {string} source @param {Piece[]} pieces @returns {{ uses: Map<string, string[]>, actions: string[] }}
 */
export function usedNames(source, pieces) {
  const text = pieces.map(piece => source.slice(piece.from, piece.to)).join('\n');
  /** @type {Map<string, string[]>} */
  const uses = new Map();
  for (const name of importedNames(source)) {
    const fields = [...source.matchAll(new RegExp(`([\\w$]+)\\s*[!?]?\\s*(?::\\s*${escaped(name)}\\b|=\\s*(?:inject\\(\\s*${escaped(name)}\\b|new\\s+${escaped(name)}\\b|${escaped(name)}\\())`, 'g'))].map(match => match[1]);
    const methods = [name, ...fields].flatMap(holder => [...text.matchAll(new RegExp(`(?<![\\w$])${escaped(holder)}\\s*[!?]?\\.\\s*([\\w$]+)\\s*(?:<[^>\\n]*>)?\\(`, 'g'))].map(match => match[1]));
    if (methods.length) uses.set(name, [...new Set(methods)]);
    else if (new RegExp(`(?<![\\w$.])${escaped(name)}\\s*(?:<[^>\\n]*>)?\\(`).test(text)) uses.set(name, [name]);
  }
  const actions = [...text.matchAll(/\bdispatch\s*\(\s*(?:\{\s*type\s*:\s*)?([\w$]+(?:\.[\w$]+)*)/g)].map(match => match[1]);
  return { uses, actions: [...new Set(actions)] };
}

const CALL = /([\w$)\]]+)?\s*(\.)?\s*\b(get|post|put|patch|delete|request|fetch|ajax)\s*(?:<[^;(]*>)?\s*\(/gi;
const CLIENT = /http|axios|api|client|fetch|request|rest/i;

/** A name with its members: `Enderecos.pedidos.listar`. */
const CHAIN = /(?<![\w$.'"`])(?:this\??\.)?([A-Za-z_$][\w$]*(?:\??\.[\w$]+)*)/g;
const memberOf = (/** @type {string} */ chain) => chain.split(/\??\./).pop() ?? '';

/** The text a name is given in a file: `listar: '/pedidos'`, `BASE = "/v1"`. Of several, the one after the group it is in. @param {string} source @param {string} chain */
export function writtenText(source, chain) {
  const names = chain.split(/\??\./), group = names.length > 2 ? source.search(new RegExp(`(?<![\\w$])${escaped(names[names.length - 2])}\\s*[:=]`)) : -1;
  const value = new RegExp(`(?<![\\w$])['"]?${escaped(memberOf(chain))}['"]?\\s*(?::\\s*string\\s*)?[:=]\\s*(['"\`])([^'"\`\\n]+)\\1`);
  return value.exec(source.slice(Math.max(0, group)))?.[2] ?? value.exec(source)?.[2];
}

/** The names of an address that another file may give a text to. @param {string} expression @param {string} source */
export function namesToFind(expression, source) {
  const code = expression.replace(/'[^'\n]*'|"[^"\n]*"/g, ' ').replace(/`(?:[^`\\]|\\.)*`/g, text => [...text.matchAll(/\$\{([^}]*)\}/g)].map(match => match[1]).join(' '));
  return [...code.matchAll(CHAIN)].map(match => match[1]).filter(chain => /^[A-Z]/.test(chain) && writtenText(source, chain) === undefined);
}

/** An address written in the code, with what changes from one call to the next as `:x`. @param {string} expression @param {string} source @param {Map<string, string>} [elsewhere] what other files give the names */
export function addressOf(expression, source, elsewhere = new Map()) {
  const textFor = (/** @type {string} */ chain) => { const clean = chain.replace(/^this\??\./, ''); return elsewhere.get(clean) ?? writtenText(source, clean) ?? ':x'; };
  const parts = [...expression.matchAll(/`((?:[^`\\]|\\.)*)`|'([^'\n]*)'|"([^"\n]*)"|([\w$]+(?:\??\.[\w$]+)*)(\()?/g)].map(([, template, single, double, chain, called]) => template !== undefined
    ? template.replace(/\$\{\s*([\w$.?]+)\s*\}/g, (_all, inner) => textFor(inner)) : single ?? double ?? (called ? ':x' : textFor(chain)));
  const path = parts.join('').replace(/\$\{[^}]*\}/g, ':x').replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/^(?::x)+(?=[\w/])/, '').split(/[?#]/)[0].replace(/(?::x)+/g, ':x');
  return /[\w-]*\/[\w-]|^\/?[a-z][\w-]*$/i.test(path) ? path.replace(/^(?!\/)/, '/') : undefined;
}

/** What a local name of the same method was given before the call: `const url = …`. @param {string} expression @param {string} before */
function spelledOut(expression, before) {
  if (!/^[\w$]+$/.test(expression)) return expression;
  const given = [...before.matchAll(new RegExp(`(?:const|let|var)\\s+${escaped(expression)}\\s*(?::\\s*[\\w$]+\\s*)?=\\s*([^;]+?)\\s*(?:;|\\n\\s*(?:const|let|return|this|if)\\b)`, 'g'))].pop()?.[1];
  return given ?? expression;
}

/** The HTTP calls in a piece of a file. `written` is the address as the code writes it. @param {string} source @param {Piece[]} pieces @returns {{ line: number, verb?: string, written: string }[]} */
export function httpCalls(source, pieces) {
  const calls = new Map();
  for (const { from, to } of pieces) {
    const text = source.slice(from, to);
    for (const match of text.matchAll(CALL)) {
      const [whole, receiver = '', dot, word] = match;
      const client = CLIENT.test(receiver) || (!dot && /^(fetch|ajax|request)$/i.test(word));
      const open = from + (match.index ?? 0) + whole.length - 1, inside = source.slice(open + 1, closing(source, open)).trim();
      if (!client && !/^(?:[\w$.]+\s*\+\s*)?['"`][^'"`]*\//.test(inside)) continue;
      const byObject = /^\{/.test(inside) ? firstArgument(/\burl\s*:\s*([\s\S]*)/.exec(inside)?.[1] ?? '') : undefined;
      const first = byObject || firstArgument(/^request$/i.test(word) && /^['"](?:GET|POST|PUT|PATCH|DELETE)['"]\s*,/i.test(inside) ? inside.slice(inside.indexOf(',') + 1) : inside);
      const verb = /^(get|post|put|patch|delete)$/i.test(word) ? word : /\bmethod\s*:\s*['"](\w+)/.exec(inside)?.[1] ?? /^['"](\w+)['"]\s*,/.exec(inside)?.[1] ?? (/^fetch$/i.test(word) ? 'get' : undefined);
      const at = lineAt(source, open);
      calls.set(at, { line: at, ...(verb ? { verb: verb.toUpperCase() } : {}), written: spelledOut((first ?? '').trim(), text.slice(0, match.index)).replace(/\s+/g, ' ') });
    }
  }
  return [...calls.values()];
}

/** @param {string} text */
function firstArgument(text) {
  let depth = 0, quote = '';
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quote) { if (char === quote) quote = ''; continue; }
    if (char === '"' || char === "'" || char === '`') quote = char;
    else if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) { if (--depth < 0) return text.slice(0, at); }
    else if (char === ',' && !depth) return text.slice(0, at);
  }
  return text;
}

const HANDLER = /(?:\([\w.-]+\)|@[\w.-]+|\bon[A-Z]\w*|\bon:\w+)\s*=\s*["'{]+\s*(?:\(\)\s*=>\s*)?(?:this\.)?([\w$]+)/g;
const TAGS_BACK = 4;

/** What the element on a line of a template calls when it is used, or the one around it: `(click)="cancelar(pedido)"`, `onClick={cancelar}`. @param {string} source @param {number} line */
export function handlersNear(source, line) {
  const end = source.split('\n').slice(0, line).join('\n').length;
  const from = Math.max(0, end - 2000), tags = [...source.slice(from, end).matchAll(/<([A-Za-z][\w.-]*)/g)].reverse().slice(0, TAGS_BACK);
  for (const tag of tags) {
    const start = from + (tag.index ?? 0);
    if (new RegExp(`</${escaped(tag[1])}\\s*>`).test(source.slice(start, end).split('\n').slice(0, -1).join('\n'))) continue;
    const opening = /^<[\s\S]*?[^=]>/.exec(source.slice(start, start + 2000))?.[0] ?? '';
    const names = [...new Set([...opening.matchAll(HANDLER)].map(match => match[1]))];
    if (names.length) return names;
  }
  return [];
}

/** Which screen a route line opens: the file it loads or the name of the component. @param {string} source @param {number} line */
export function routeTarget(source, line) {
  const near = source.split('\n').slice(line - 1, line + 4).join('\n').split(/\n\s*\{\s*path\s*:/)[0];
  const file = /\bimport\(\s*['"](\.[^'"]+)/.exec(near)?.[1];
  const component = /\bcomponent\s*:\s*([\w$]+)|\belement\s*[:=]\s*\{?\s*<([\w$]+)/.exec(near);
  return file ? { file } : component ? { component: component[1] ?? component[2] } : undefined;
}

const partsOf = (/** @type {string} */ address) => address.split('/').filter(Boolean);
const VARIABLE = /^(?::|\{|<|\*|\$)/;

/** In a file whose class answers for the start of an address, the line of the method that answers for the rest. @param {string} source @param {{ verb?: string, address: string }} call @param {string} prefix what the class line says */
export function methodRoute(source, { verb, address }, prefix) {
  const said = partsOf(prefix), all = partsOf(address);
  const start = all.findIndex((_part, at) => said.every((part, index) => VARIABLE.test(part) || part === all[at + index]));
  if (start < 0) return undefined;
  const rest = all.slice(start + said.length);
  const lines = source.split('\n');
  const answers = lines.findIndex(text => {
    const match = /@(Get|Post|Put|Patch|Delete|All)(?:Mapping)?\s*(?:\(\s*(?:(?:value|path)\s*=\s*)?(?:['"`]([^'"`]*)['"`])?)?|\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*"([^"]*)")?/i.exec(text);
    if (!match || (verb && !/^all$/i.test(match[1] ?? '') && (match[1] ?? match[3]).toUpperCase() !== verb)) return false;
    const own = partsOf(match[2] ?? match[4] ?? '');
    return own.length === rest.length && own.every((part, at) => VARIABLE.test(part) || VARIABLE.test(rest[at]) || part === rest[at]);
  });
  return answers < 0 ? undefined : answers + 1;
}
