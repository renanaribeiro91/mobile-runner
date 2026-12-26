import { useMemo } from 'react';
import type { Node } from '../types/value-tree.types';
import { jsonIn, textArgs } from '../model/value-node';
import { TreeBranch } from './TreeBranch';

/** The console values as DevTools shows them: each object opens to its keys, and a limit that cut a value says so in the value. */
export function ValueTree({ args }: { args: Node[] }) {
  const pieces = useMemo(() => args.flatMap(node => typeof node === 'string' && !jsonIn(node) ? textArgs(node) ?? [node] : [node]), [args]);
  return <div className="value-tree" data-testid="value-tree">{pieces.map((node, at) => <div key={at}>{typeof node === 'string' && !jsonIn(node) ? <span className="tree-text">{node}</span> : <TreeBranch node={node} depth={0} />}</div>)}</div>;
}
