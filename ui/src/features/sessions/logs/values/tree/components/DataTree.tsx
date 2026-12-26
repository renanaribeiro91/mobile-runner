import { toNode } from '../model/value-node';
import { JsonTree } from './JsonTree';

/** Any data the app holds (a store state, a stored value) as the same tree the console uses; a string with JSON opens as JSON. */
export function DataTree({ value }: { value: unknown }) {
  return <JsonTree node={toNode(value)} />;
}
