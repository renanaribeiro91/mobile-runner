import { useMemo, useState } from 'react';
import { jsonParts } from './format';

export type Node = string | number | boolean | null | { $: string } | { $o: string; p: [string, Node][] } | { $a: string; n: number; p: Node[] };
export type Frame = { function: string; url: string; line: number; column: number };
export type LogDetail = { args?: Node[]; stack?: Frame[]; url?: string; line?: number; host?: string; size?: number; verb?: string; ok?: boolean; ms?: number; viaServiceWorker?: boolean; serviceWorker?: boolean; times?: string[]; group?: { path: string[]; collapsed?: boolean; start?: boolean } };

const OPEN_DEPTH = 2;
/** A structure with more entries than this starts closed, as in DevTools: opening it is one click, scrolling past it is not. */
const LARGE = 8;
const PREVIEW_KEYS = 4;
const PAGE = 100;
const JSON_TEXT_MAX = 1_000_000;
type Structure = Extract<Node, { p: unknown }>;
const isStructure = (node: Node): node is Structure => node !== null && typeof node === 'object' && !('$' in node);
const title = (node: Structure) => '$a' in node ? `${node.$a}(${node.n})` : node.$o || 'Object';
const preview = (node: Structure) => '$a' in node ? title(node) : `${title(node)} { ${node.p.slice(0, PREVIEW_KEYS).map(([key]) => key).join(', ')}${node.p.length > PREVIEW_KEYS ? ', …' : ''} }`;

/** The object or array a string holds as JSON (an API answer logged as text), or null. */
function jsonValue(text: string): object | undefined {
  const start = text.trimStart()[0];
  if ((start !== '{' && start !== '[') || text.length > JSON_TEXT_MAX) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}
const jsonIn = (text: string): Node | null => { const value = jsonValue(text); return value === undefined ? null : toNode(value); };

function Leaf({ node, depth = 0 }: { node: Node; depth?: number }) {
  const parsed = useMemo(() => typeof node === 'string' ? jsonIn(node) : null, [node]);
  if (parsed) return <span className="tree-json"><span className="tree-atom">JSON </span><Branch node={parsed} depth={depth} /></span>;
  if (node !== null && typeof node === 'object') return <span className="tree-atom">{(node as { $: string }).$}</span>;
  return <span className="tree-value" data-type={node === null ? 'null' : typeof node}>{typeof node === 'string' ? JSON.stringify(node) : String(node)}</span>;
}

function Branch({ node, depth }: { node: Node; depth: number }) {
  const [open, setOpen] = useState(() => depth < OPEN_DEPTH && (!isStructure(node) || node.p.length <= LARGE));
  const [shown, setShown] = useState(PAGE);
  if (!isStructure(node)) return <Leaf node={node} depth={depth} />;
  const entries: [string, Node][] = '$a' in node ? node.p.map((item, at) => [String(at), item]) : node.p;
  if (!entries.length) return <span className="tree-atom">{'$a' in node ? `${title(node)} []` : `${title(node)} {}`}</span>;
  return <details className="tree" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{preview(node)}</summary>
    {open && <ul>
      {entries.slice(0, shown).map(([key, value], at) => <li key={`${key}-${at}`}><span className="tree-key">{key}</span>: <Branch node={value} depth={depth + 1} /></li>)}
      {entries.length > shown && <li><button type="button" className="link" onClick={() => setShown(count => count + PAGE)}>Mostrar mais {Math.min(PAGE, entries.length - shown)} de {entries.length - shown}</button></li>}
    </ul>}
  </details>;
}

/** The console values as DevTools shows them: each object opens to its keys, and a limit that cut a value says so in the value. */
export function ValueTree({ args }: { args: Node[] }) {
  const pieces = useMemo(() => args.flatMap(node => typeof node === 'string' && !jsonIn(node) ? textArgs(node) ?? [node] : [node]), [args]);
  return <div className="value-tree" data-testid="value-tree">{pieces.map((node, at) => <div key={at}>{typeof node === 'string' && !jsonIn(node) ? <span className="tree-text">{node}</span> : <Branch node={node} depth={0} />}</div>)}</div>;
}

/** The pieces of a console line whose objects came as text, the objects as trees; null when it holds none. */
export function textArgs(text: string): Node[] | null {
  const parts = jsonParts(text);
  return parts && parts.map(part => typeof part === 'string' ? part : toNode(part));
}

const toNode = (value: unknown): Node => Array.isArray(value) ? { $a: 'Array', n: value.length, p: value.map(toNode) }
  : value !== null && typeof value === 'object' ? { $o: '', p: Object.entries(value).map(([key, item]) => [key, toNode(item)]) }
  : value as Node;

export function parseJsonNode(text: string): Node | null {
  try { return toNode(JSON.parse(text)); } catch { return null; }
}

/** What a value is in the saved file and the copied text: a string that holds JSON is the JSON itself. */
const toValue = (node: Node): unknown => node === null || typeof node !== 'object' ? (typeof node === 'string' ? jsonValue(node) ?? node : node) : '$' in node ? node.$ : '$a' in node ? node.p.map(toValue) : Object.fromEntries(node.p.map(([key, item]) => [key, toValue(item)]));

export const argsAsJson = (args: Node[]) => JSON.stringify(args.length === 1 ? toValue(args[0]) : args.map(toValue), null, 2);

export function JsonTree({ node }: { node: Node }) {
  return <div className="value-tree" data-testid="json-tree">{typeof node === 'object' && node !== null ? <Branch node={node} depth={0} /> : <Leaf node={node} />}</div>;
}

/** Any data the app holds (a store state, a stored value) as the same tree the console uses; a string with JSON opens as JSON. */
export function DataTree({ value }: { value: unknown }) {
  return <JsonTree node={toNode(value)} />;
}

/** Whether a value is structure worth a tree (an object, or a string holding JSON) rather than one line of text. */
export const holdsData = (value: unknown) => (value !== null && typeof value === 'object') || (typeof value === 'string' && jsonValue(value) !== undefined);

/** The file of a frame, where it is read first: the folders stay in the tooltip. */
const fileOf = (url: string) => url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? url;

export function StackTrace({ detail }: { detail: LogDetail }) {
  const frames = detail.stack ?? [];
  if (!frames.length && !detail.url) return null;
  return <details className="stack-trace">
    <summary>{frames.length ? 'Pilha de chamadas' : 'Origem'}{detail.url ? ` · ${detail.url}${detail.line ? `:${detail.line}` : ''}` : ''}</summary>
    {frames.length > 0 && <ol>{frames.map((frame, at) => <li key={at}>{frame.function || '(anônima)'} <span className="tree-atom frame-at" title={`${frame.url}:${frame.line}:${frame.column}`}>{fileOf(frame.url)}:{frame.line}</span></li>)}</ol>}
  </details>;
}

/** The detail as plain text for Salvar logs: the call stack under the line. */
export const detailAsText = (detail?: LogDetail) => (detail?.stack ?? []).map(frame => `    em ${frame.function || '(anônima)'} (${frame.url}:${frame.line}:${frame.column})`).join('\n')
  || (detail?.url ? `    em ${detail.url}${detail.line ? `:${detail.line}` : ''}` : '');
