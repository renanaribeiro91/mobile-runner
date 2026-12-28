import { amount, cacheShare, missingText } from '../model/usage-text';
import type { Usage } from '../types/usage.types';
import { UsageRows } from './UsageRows';

/** What the agents spent on this session, as Claude recorded each request: the totals, then where they went. */
export function UsagePanel({ usage }: { usage: Usage }) {
  const missing = missingText(usage);
  return <div className="usage-panel" data-testid="usage-panel">
    <dl className="usage-totals">
      <div><dt>Enviados</dt><dd>{amount(usage.sent)}</dd></div>
      <div><dt>Do cache</dt><dd>{amount(usage.cached)}<small>{cacheShare(usage)}</small></dd></div>
      <div><dt>Escritos pelo Claude</dt><dd>{amount(usage.written)}</dd></div>
      <div><dt>Pedidos</dt><dd>{amount(usage.requests)}</dd></div>
    </dl>
    {missing && <p className="hint" role="status">{missing}</p>}
    {usage.requests > 0 && <table className="usage-table">
      <thead><tr><th scope="col">Ação</th><th scope="col">Pedidos</th><th scope="col">Enviados</th><th scope="col">Do cache</th><th scope="col">Escritos</th></tr></thead>
      <UsageRows items={usage.actions} />
      {usage.agents.length > 1 && <UsageRows title="Por agente" items={usage.agents} />}
      {usage.skills.length > 0 && <UsageRows title="Por skill" items={usage.skills} />}
    </table>}
    <p className="hint">Em tokens. O que vem do cache custa uma fração do que é enviado.</p>
  </div>;
}
