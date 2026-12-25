// @ts-check
import { bestMatch, resolveTerm } from '../../../shared/domain/values/resolution.mjs';
import { LIVE_STATES } from '../../../shared/domain/sessions/session-states.mjs';
import { isObject, targetField } from './coerce.mjs';

/** @typedef {import('../tools/tool.d.mts').Call} Call */
/** @typedef {import('./ask.mjs').Ask} Ask */

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const isLive = (/** @type {any} */ session) => LIVE_STATES.has(session.state);
export const isEnded = (/** @type {any} */ session) => !LIVE_STATES.has(session.state);

/** What a person calls the platform of a session besides its id: "o celular", "o navegador". */
const PLATFORM_WORDS = { web: 'navegador browser', android: 'celular aparelho', ios: 'iphone celular aparelho' };

/** @param {Record<string, any>} session @param {Map<string, string>} names */
const sessionName = (session, names) => `${names.get(session.repositoryId) ?? ''} ${session.platform} ${session.variant ?? ''}`.trim();

/** @param {Record<string, any>} session @param {Map<string, string>} names */
const sessionLine = (session, names) => `${session.id} (${names.get(session.repositoryId) ?? session.repositoryId}${session.variant ? ` · ${session.variant}` : ''}, ${session.platform}, ${session.state})`;

/** The sessions, with the name of each project. @param {Call} call @returns {Promise<{ sessions: any[], names: Map<string, string> }>} */
async function sessionsAndNames(call) {
  const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]);
  return { sessions, names: new Map(catalog.map((/** @type {any} */ project) => [project.id, project.manifest?.displayName ?? project.id])) };
}

/** What is said of a session that is not there: the term as the person gave it and the ones that run. @param {string} term @param {any[]} active @param {Map<string, string>} names */
const absent = (term, active, names) => `Não achei a sessão "${term}". ${active.length ? `Em execução:\n${active.map(session => `- ${sessionLine(session, names)}`).join('\n')}` : 'Nenhuma sessão em execução; use session_run para abrir uma.'}`;

/** The session a failed call named, said as the real term with the sessions that run. @param {any} tool @param {any} given @param {Call} call */
export async function missingSession(tool, given, call) {
  const [key, term] = Object.entries(isObject(given) ? given : {}).find(([name]) => targetField(name, tool.inputSchema.properties) === 'session') ?? [];
  const { sessions, names } = await sessionsAndNames(call).catch(() => ({ sessions: [], names: new Map() }));
  const active = sessions.filter(isLive);
  if (key) return absent(String(term), active, names);
  // No session was named: one went away while the Runner answered, which is not the person's mistake.
  return `Uma sessão deixou de existir no Runner enquanto ele respondia. Chame ${tool.name} de novo.${active.length ? ` Em execução:\n${active.map(session => `- ${sessionLine(session, names)}`).join('\n')}` : ''}`;
}

/** @param {string | undefined} term @param {Call} call @param {string} [phrase] the whole request, whose words may name the session when `term` does not @param {((session: any) => boolean)[]} [pools] which sessions the tool can use, the first group that has any wins @returns {Promise<{ id: string, note?: string } | { question: string, ask?: Ask }>} */
export async function resolveSession(term, call, phrase, pools = [isLive]) {
  if (term && UUID.test(term)) return { id: term };
  const { sessions, names } = await sessionsAndNames(call);
  const at = pools.findIndex(fits => sessions.some(fits));
  const active = at < 0 ? [] : sessions.filter(pools[at]);
  const running = active.some(isLive);
  const options = (/** @type {any[]} */ list) => list.map(session => ({ id: session.id, name: sessionName(session, names) }));
  const named = (/** @type {any[]} */ list) => list.map(session => ({ id: session.id, name: `${sessionName(session, names)} ${/** @type {Record<string, string>} */ (PLATFORM_WORDS)[session.platform] ?? ''}`, folder: session.repositoryId }));
  if (!term) {
    const spoken = phrase && active.length > 1 ? bestMatch(phrase, named(active)) : null;
    if (spoken) return { id: spoken.id, note: `Usei a sessão ${sessionLine(active.find(session => session.id === spoken.id), names)} pelo que você disse.` };
    if (active.length === 1) return { id: active[0].id, note: `Usei a sessão ${sessionLine(active[0], names)}, a única ${running ? 'em execução' : 'que serve'}.` };
    if (!active.length) return { question: 'Não há sessão em execução. Para abrir uma, use session_run com o pedido da pessoa (o app, a plataforma e, se for o caso, o projeto ligado).' };
    // Reading what already ended, with nothing running, is about the last one; an action on an ended session still asks which.
    if (at > 0 && !running) {
      const last = active.reduce((latest, session) => String(session.createdAt ?? '') > String(latest.createdAt ?? '') ? session : latest);
      return { id: last.id, note: `Nada está em execução: usei a última sessão, ${sessionLine(last, names)}.` };
    }
    return { question: `${running ? 'Há mais de uma sessão em execução' : 'Mais de uma sessão serve'}. Qual delas?\n${active.map(session => `- ${sessionLine(session, names)}`).join('\n')}\nChame de novo com session.`, ask: { field: 'session', options: options(active) } };
  }
  for (const pool of [active, sessions]) {
    const found = resolveTerm(term, named(pool));
    if ('item' in found) return { id: found.item.id, ...(found.item.id === term ? {} : { note: `Usei a sessão ${found.item.id} para "${term}".` }) };
    if ('many' in found) return { question: `"${term}" combina com mais de uma sessão. Qual delas?\n${found.many.slice(0, 8).map(item => `- ${sessionLine(pool.find(session => session.id === item.id), names)}`).join('\n')}\nChame de novo com o id.`, ask: { field: 'session', options: options(found.many.slice(0, 8).map(item => pool.find(session => session.id === item.id))) } };
    const near = bestMatch(term, named(pool));
    if (near) return { id: near.id, note: `Usei a sessão ${near.id} para "${term}".` };
  }
  return { question: absent(term, active, names) };
}
