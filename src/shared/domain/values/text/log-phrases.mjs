// @ts-check
import { words, has } from './phrases.mjs';

/**
 * Log filters for a request in plain words ("o que deu erro", "as chamadas que falharam", "o log do app").
 * @param {string} text @returns {{ filters: Record<string, any> } | { options: string[] }}
 */
export function interpretLogs(text) {
  const said = words(text);
  /** @type {Record<string, any>} */
  const filters = {};
  const request = has(said, /chamada|requisicao|request|rede|network|api|http/);
  if (has(said, /falh|erro|error|quebr|deu ruim|fail|broke|problem/)) {
    if (request) Object.assign(filters, { channel: ['http'], statusMin: 400 });
    else filters.severity = 'error';
  } else if (has(said, /aviso|warning|warn/)) filters.severity = 'warn';
  else if (request) filters.channel = ['http'];
  if (has(said, /nativ|logcat|sistema|native/)) filters.channel = ['android', 'ios'];
  else if (has(said, /console|do app|app log/) && !request) filters.channel = ['console'];
  else if (has(said, /build|compil/)) filters.channel = ['build'];
  if (has(said, /agente|o que (o claude|voce) fez|activity/)) filters.channel = ['activity'];
  if (Object.keys(filters).length || has(said, /\b(logs?|registros?|eventos?)\b/)) return { filters };
  return { options: ['o que deu erro', 'as chamadas que falharam', 'os avisos', 'as requisições', 'o log do app (console)', 'o log nativo do aparelho', 'o que o agente fez'] };
}
