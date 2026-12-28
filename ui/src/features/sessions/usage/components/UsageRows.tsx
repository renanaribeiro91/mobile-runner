import { amount } from '../model/usage-text';
import type { SpentBy } from '../types/usage.types';

/** One way of looking at the same spending: each group adds up to the totals. */
export function UsageRows({ title, items }: { title?: string; items: SpentBy[] }) {
  return <tbody>
    {title && <tr className="usage-group"><th scope="rowgroup" colSpan={5}>{title}</th></tr>}
    {items.map(item => <tr key={item.name}><th scope="row">{item.name}</th><td>{amount(item.requests)}</td><td>{amount(item.sent)}</td><td>{amount(item.cached)}</td><td>{amount(item.written)}</td></tr>)}
  </tbody>;
}
