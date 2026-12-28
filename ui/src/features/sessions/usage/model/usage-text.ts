import type { Usage } from '../types/usage.types';

export const amount = (value: number) => value.toLocaleString('pt-BR');

/** Whether an agent worked on the session at all. */
export const wasUsed = (usage: Usage | null) => Boolean(usage && usage.requests + usage.unmeasured + usage.unknown > 0);

/** How much of what Claude read came from its cache, which costs a fraction of the rest. */
export const cacheShare = ({ sent, cached }: Usage) => sent + cached ? `${Math.floor(cached / (sent + cached) * 100)}% do que o Claude leu` : '';

/** What the totals leave out, said only when there is something. */
export const missingText = ({ unmeasured, unknown }: Usage) => {
  const left = unmeasured + unknown;
  return left ? `${left === 1 ? '1 pedido ficou' : `${amount(left)} pedidos ficaram`} fora da soma: o Claude não registrou o gasto.` : '';
};
