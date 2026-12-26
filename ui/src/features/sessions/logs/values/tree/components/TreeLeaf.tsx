import type { Node } from '../types/value-tree.types';

/** One value with nothing inside: a number, a text, or a mark the Runner left where a value was cut. */
export function TreeLeaf({ node }: { node: Node }) {
  if (node !== null && typeof node === 'object') return <span className="tree-atom">{(node as { $: string }).$}</span>;
  return <span className="tree-value" data-type={node === null ? 'null' : typeof node}>{typeof node === 'string' ? JSON.stringify(node) : String(node)}</span>;
}
