// @ts-check
const amount = (/** @type {number} */ value) => value.toLocaleString('pt-BR');
/** What the agents spent on the session, in one line; empty when none used it. @param {any} usage */
export const usageText = usage => !usage?.requests ? '' : `Tokens gastos pelo agente nesta sessão: ${amount(usage.sent)} enviados, ${amount(usage.cached)} do cache, ${amount(usage.written)} escritos, em ${amount(usage.requests)} ${usage.requests === 1 ? 'pedido' : 'pedidos'}${usage.unmeasured + usage.unknown ? ` (${amount(usage.unmeasured + usage.unknown)} sem medida, fora da soma)` : ''}.`;
