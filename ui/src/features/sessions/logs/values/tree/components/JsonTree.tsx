import type { Node } from '../types/value-tree.types';
import { TreeBranch } from './TreeBranch';

export function JsonTree({ node }: { node: Node }) {
  return <div className="value-tree" data-testid="json-tree"><TreeBranch node={node} depth={0} /></div>;
}
