import { stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { dataDirOf, isMain } from './shared/lib.mjs';
import { askRunner, RUNNER_CLOSED, line } from './shared/runner-socket.mjs';

export const TIPOS = ['captura', 'log', 'requisição', 'store'];
const ALIAS = { requisicao: 'requisição' };

const inside = (folder, file) => { const relative = path.relative(folder, file); return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative); };

/**
 * Confirms in the Runner that a proof exists. A proof is an id, a path or an action number: never the content of a body, token or variable.
 * Resolves `{ ok: true, prova }` or `{ ok: false, motivo }`; a closed Runner is said so.
 */
export async function verificar({ dataDir = dataDirOf(), sessao, tipo, id }, ask = askRunner) {
  const kind = ALIAS[tipo] ?? tipo;
  if (!sessao || !id || !TIPOS.includes(kind)) return { ok: false, motivo: line('prova incompleta', `Informe sessão, id e um tipo entre ${TIPOS.join(', ')}`) };
  const prova = { sessao: String(sessao), tipo: kind, id: String(id) };
  const missing = what => ({ ok: false, motivo: line(`${what} não existe no Runner`, 'Confira o id (session_logs, session_request, session_capture) e tente de novo') });
  try {
    const sessions = await ask(dataDir, 'session.list', {});
    if (!sessions.some(session => session.id === prova.sessao)) return { ok: false, motivo: line(`a sessão ${prova.sessao} não existe no Runner`, 'Use sessions_list para ver as sessões') };
    if (kind === 'captura') {
      const folder = path.join(dataDir, 'artifacts', prova.sessao, 'captures');
      const file = await realpath(prova.id).catch(() => null);
      const real = await realpath(folder).catch(() => null);
      return file && real && inside(real, file) && (await stat(file)).isFile() ? { ok: true, prova } : missing('a captura');
    }
    if (kind === 'log') {
      const events = await ask(dataDir, 'logs.query', { sessionId: prova.sessao, until: prova.id, minSeverity: 'trace', limit: 1 });
      return events.at(-1)?.id === prova.id ? { ok: true, prova } : missing('o evento de log');
    }
    if (kind === 'requisição') return (await ask(dataDir, 'session.request', { sessionId: prova.sessao, id: prova.id })) ? { ok: true, prova } : missing('a requisição');
    const action = Number(prova.id);
    if (!Number.isInteger(action) || action < 0) return missing('a ação do store');
    const result = await ask(dataDir, 'inspector.store', { sessionId: prova.sessao, state: action });
    return result?.available === false || result?.state === undefined ? missing('a ação do store') : { ok: true, prova };
  } catch (error) {
    if (error.closed) return { ok: false, motivo: RUNNER_CLOSED };
    if (error.timeout) return { ok: false, motivo: error.message };
    return missing({ captura: 'a captura', log: 'o evento de log', 'requisição': 'a requisição', store: 'a ação do store' }[kind]);
  }
}

if (isMain(import.meta.url)) {
  const [sessao, tipo, id] = process.argv.slice(2);
  const resultado = await verificar({ sessao, tipo, id });
  console.log(resultado.ok ? 'Prova confirmada no Runner.' : resultado.motivo);
  process.exitCode = resultado.ok ? 0 : 1;
}
