// @ts-check
import { SOURCES_EXAMPLES } from './phrases.constants.mjs';
import { words, has } from './phrases.mjs';

/**
 * What to read from the app's storage for a request in plain words.
 * @param {string} text @returns {{ kind: string, action?: string } | { options: string[] }}
 */
export function interpretStorage(text) {
  const said = words(text);
  const kinds = [];
  if (has(said, /local ?storage|armazenamento local/)) kinds.push('local');
  if (has(said, /session ?storage|armazenamento da sessao/)) kinds.push('session');
  if (has(said, /cookie|biscoito/)) kinds.push('cookies');
  if (has(said, /indexed ?db|indexeddb/)) kinds.push('indexeddb');
  if (has(said, /sqlite|banco|database|tabela|table|\bdb\b|sql/)) kinds.push('sqlite');
  if (kinds.length === 1) return { kind: kinds[0], ...(kinds[0] === 'sqlite' || kinds[0] === 'indexeddb' ? { action: 'databases' } : {}) };
  return { options: ['mostra o localStorage', 'mostra o sessionStorage', 'mostra os cookies', 'o que tem no IndexedDB', 'o que tem no banco (SQLite do app)'] };
}

/**
 * What to do in the Fontes tab for a request in plain words ("põe um breakpoint na linha 40 do app.js", "roda isso no app: document.title", "continua").
 * @param {string} text @returns {{ request: Record<string, any> } | { options: string[] }}
 */
export function interpretSources(text) {
  const said = words(text);
  const file = text.match(/(?:do|no|em|de|of|in|at)\s+(?:arquivo\s+)?([\w./-]+\.(?:m?js|ts|tsx|jsx|html))/i)?.[1] ?? text.match(/([\w./-]+\.(?:m?js|ts|tsx|jsx))/i)?.[1];
  const line = Number(said.match(/linha\s+(\d+)|line\s+(\d+)|:(\d+)\b/)?.slice(1).find(Boolean));
  if (has(said, /(tira|remove|apaga|limpa|delete|clear)\b.*breakpoint/)) return file ? { request: { action: 'breakpoint_remove', url: file, ...(line ? { line } : {}) } } : { options: SOURCES_EXAMPLES };
  if (has(said, /breakpoint|ponto de parada|para na linha|pausa na linha|break at/)) return file && line ? { request: { action: 'breakpoint_set', url: file, line } } : { options: SOURCES_EXAMPLES };
  const run = text.match(/(?:roda|rode|executa|execute|avalia|run|eval(?:uate)?)\s+(?:isso|this|that)?\s*(?:no console|no app|na pagina|na página|in the console|in the app)?\s*[:-]\s*([\s\S]+)$/i)?.[1];
  if (run) return { request: { action: 'evaluate', expression: run.trim() } };
  if (has(said, /continua|segue|retoma|resume|continue|play/)) return { request: { action: 'resume' } };
  if (has(said, /entra na funcao|step into|passo para dentro/)) return { request: { action: 'step_into' } };
  if (has(said, /sai da funcao|step out|passo para fora/)) return { request: { action: 'step_out' } };
  if (has(said, /proximo passo|passo a passo|step over|next step|proxima linha|\bnext\b/)) return { request: { action: 'step_over' } };
  if (has(said, /\bpausa|\bpara a pagina|\bpause\b|\bbreak\b/)) return { request: { action: 'pause' } };
  if (has(said, /codigo|fonte|source|conteudo/) && file) return { request: { action: 'source', url: file } };
  if (has(said, /scripts|arquivos js|que arquivos|quais arquivos|list.*(files|scripts)/)) return { request: { action: 'scripts' } };
  return { options: SOURCES_EXAMPLES };
}
