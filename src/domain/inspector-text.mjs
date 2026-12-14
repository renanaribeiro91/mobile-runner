// @ts-check
/** What the Fontes tab and the agent's `inspector_sources` both say when the page has no debugger (the iPhone, read by the Live Reload agent). */
export const NO_DEBUGGER = 'Neste aparelho a página é lida pelo agente do Live Reload, que lê elementos, armazenamento e store, mas não tem depurador. No navegador e no Android a aba funciona.';
/** What the Desempenho tab says when the page is read by the Live Reload agent, which has no performance metrics. */
export const NO_PERFORMANCE = 'Neste aparelho a página é lida pelo agente do Live Reload, que não tem as métricas de desempenho. No navegador e no Android a aba funciona.';

/** The inspector tabs and what each says when it cannot read: `unavailable` is a neutral state with its reason, `failed` is a failure the person can retry. */
export const INSPECTOR_TABS = Object.freeze({
  elements: { label: 'Elementos', unavailable: 'Elementos indisponíveis', failed: 'Não foi possível abrir os Elementos' },
  sources: { label: 'Fontes', unavailable: 'Fontes indisponíveis', failed: 'Não foi possível abrir as Fontes' },
  storage: { label: 'Armazenamento', unavailable: 'Armazenamento indisponível', failed: 'Não foi possível ler o Armazenamento' },
  performance: { label: 'Desempenho', unavailable: 'Desempenho indisponível', failed: 'Não foi possível medir o Desempenho' },
  store: { label: 'Store', unavailable: 'Store indisponível', failed: 'Não foi possível ler o Store' },
});

/** Unavailable (the page or device does not offer the reading; retrying changes nothing) versus failed (it should answer and did not). @param {string} code @returns {'unavailable' | 'failed'} */
export const inspectorProblemKind = code => code === 'INSPECTOR_UNAVAILABLE' ? 'unavailable' : 'failed';
