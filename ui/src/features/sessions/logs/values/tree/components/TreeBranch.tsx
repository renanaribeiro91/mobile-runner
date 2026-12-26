import { useMemo, useState } from 'react';
import { OPEN_DEPTH, LARGE, PAGE } from '../constants/value-tree.constants.ts';
import type { Node } from '../types/value-tree.types';
import { isStructure, jsonIn, preview, title } from '../model/value-node';
import { TreeLeaf } from './TreeLeaf';

/** One value of the tree: a structure opens to its keys, and a text that holds JSON opens as JSON. */
export function TreeBranch({ node, depth }: { node: Node; depth: number }) {
  const [open, setOpen] = useState(() => depth < OPEN_DEPTH && (!isStructure(node) || node.p.length <= LARGE));
  const [shown, setShown] = useState(PAGE);
  const parsed = useMemo(() => typeof node === 'string' ? jsonIn(node) : null, [node]);
  if (parsed) return <span className="tree-json"><span className="tree-atom">JSON </span><TreeBranch node={parsed} depth={depth} /></span>;
  if (!isStructure(node)) return <TreeLeaf node={node} />;
  const entries: [string, Node][] = '$a' in node ? node.p.map((item, at) => [String(at), item]) : node.p;
  if (!entries.length) return <span className="tree-atom">{'$a' in node ? `${title(node)} []` : `${title(node)} {}`}</span>;
  return <details className="tree" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{preview(node)}</summary>
    {open && <ul>
      {entries.slice(0, shown).map(([key, value], at) => <li key={`${key}-${at}`}><span className="tree-key">{key}</span>: <TreeBranch node={value} depth={depth + 1} /></li>)}
      {entries.length > shown && <li><button type="button" className="link" onClick={() => setShown(count => count + PAGE)}>Mostrar mais {Math.min(PAGE, entries.length - shown)} de {entries.length - shown}</button></li>}
    </ul>}
  </details>;
}
