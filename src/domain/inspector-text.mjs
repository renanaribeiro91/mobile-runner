// @ts-check
/** What the Fontes tab and the agent's `inspector_sources` both say when the page has no debugger (the iPhone, read by the Live Reload agent). */
export const NO_DEBUGGER = 'Neste aparelho a página é lida pelo agente do Live Reload, que lê elementos, armazenamento e store, mas não tem depurador. No navegador e no Android a aba funciona.';
/** What the Armazenamento tab says about cookies the page's script cannot reach (HttpOnly) when the Web Inspector connection that lists them is not attached: the Simulator always has it, an iPhone only on the cable. */
export const NO_HTTPONLY = 'Aqui aparecem só os cookies que a própria página consegue ler. Os protegidos, que a página não lê, só aparecem com o iPhone ligado ao Mac por cabo e o Inspetor Web ligado (Ajustes, Safari, Avançado).';
/** What the Armazenamento tab says about SQLite in a browser session. */
export const NO_SQLITE = 'O navegador não tem arquivos de banco do app. Use o IndexedDB.';

/** What a mode cannot read, known before the tab is opened, so the tab says it up front with what to do instead of failing after a click. @param {string | undefined} platform @returns {{ sqlite?: string }} */
export const inspectorLimits = platform => platform === 'web' ? { sqlite: NO_SQLITE } : {};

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
