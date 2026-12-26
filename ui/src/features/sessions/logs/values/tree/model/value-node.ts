import { jsonValue } from '../../../../../../../../src/contexts/observation/domain/report/session/session-report.mjs';
import { jsonParts } from '../../../request/body/model/format';
import { PREVIEW_KEYS } from '../constants/value-tree.constants.ts';
import type { Node, Structure } from '../types/value-tree.types';

export const isStructure = (node: Node): node is Structure => node !== null && typeof node === 'object' && !('$' in node);
export const title = (node: Structure) => '$a' in node ? `${node.$a}(${node.n})` : node.$o || 'Object';
export const preview = (node: Structure) => '$a' in node ? title(node) : `${title(node)} { ${node.p.slice(0, PREVIEW_KEYS).map(([key]) => key).join(', ')}${node.p.length > PREVIEW_KEYS ? ', …' : ''} }`;

export const jsonIn = (text: string): Node | null => { const value = jsonValue(text); return value === undefined ? null : toNode(value); };

/** The pieces of a console line whose objects came as text, the objects as trees; null when it holds none. */
export function textArgs(text: string): Node[] | null {
  const parts = jsonParts(text);
  return parts && parts.map(part => typeof part === 'string' ? part : toNode(part));
}

export const toNode = (value: unknown): Node => Array.isArray(value) ? { $a: 'Array', n: value.length, p: value.map(toNode) }
  : value !== null && typeof value === 'object' ? { $o: '', p: Object.entries(value).map(([key, item]) => [key, toNode(item)]) }
  : value as Node;

export function parseJsonNode(text: string): Node | null {
  try { return toNode(JSON.parse(text)); } catch { return null; }
}

/** Whether a value is structure worth a tree (an object, or a string holding JSON) rather than one line of text. */
export const holdsData = (value: unknown) => (value !== null && typeof value === 'object') || (typeof value === 'string' && jsonValue(value) !== undefined);
