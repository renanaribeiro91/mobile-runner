import { DataTree } from '../../logs/values/tree/components/DataTree';
import type { Diff } from '../types/store.types';

export function StateChange({ item }: { item: Diff }) {
  return <li data-kind={item.kind}><code>{item.path}</code> {item.kind === 'changed'
    ? <><DataTree value={item.before} /><span className="store-arrow" aria-label="virou">→</span><DataTree value={item.after} /></>
    : item.kind === 'added' ? <><span className="store-kind">adicionado</span><DataTree value={item.after} /></> : <span className="store-kind">removido</span>}</li>;
}
