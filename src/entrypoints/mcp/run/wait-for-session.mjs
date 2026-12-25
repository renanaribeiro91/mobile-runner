// @ts-check
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { TERMINAL_STATES } from '../../../shared/domain/sessions/session-states.mjs';
import { sleep } from '../server/tool-kit.mjs';

/** @typedef {import('../tools/tool.d.mts').Call} Call */

/** How long a ready session waits for its first screen to have something on it, and how much of it the answer brings. */
const FIRST_SCREEN_MS = 20_000;
const FIRST_SCREEN_NODES = 60;

const FAILED_STATES = new Set([...TERMINAL_STATES, 'STOPPING', 'STOP_FAILED']);

/** @param {any} session */
const sessionUrl = session => session.serverUrl ?? session.remoteUrl ?? (session.port ? `http://localhost:${session.port}` : undefined);
const READY = new Set(['REMOTE_HTTP_READY', 'APP_LAUNCHED']);
// A host dev server answering is not the app open: the Runner's browser check (APP_READY, or appReady FAILED) settles it.
const isReady = (/** @type {any} */ session) => session.state === 'APP_READY' || (session.state === 'RUNNING' && READY.has(session.readiness));
const notOpened = (/** @type {any} */ session) => session.state === 'RUNNING' && session.readiness === 'HTTP_READY' && session.appReady === 'FAILED';
/** What the Runner's check saw when the app did not open, cut to one line. @param {any} session */
export const notOpenedText = session => {
  const cause = String(session.appReadyErrors?.[0] ?? '').replace(/\s+/g, ' ').trim();
  return `o servidor responde, mas o app não abriu na conferência do Runner${cause ? ` (${cause.length > 240 ? `${cause.slice(0, 240)}…` : cause})` : ''}`;
};
const isBuiltOnly = (/** @type {any} */ session) => session.state === 'RUNNING' && session.readiness === 'ARTIFACT_READY';

/** What the app shows when the session is ready, so "ready" is said of a screen that was read; without a control to read it, what to do next. It never turns the control on. @param {string} id @param {number} end @param {number} pollMs @param {Call} call */
async function firstScreen(id, end, pollMs, call) {
  const later = 'Use device_observe para ver a tela e session_summary para o estado e os erros.';
  for (const stop = Math.min(end, Date.now() + FIRST_SCREEN_MS); ;) {
    const report = await call('device.capabilities', { sessionId: id }).catch(() => null);
    if (!report || !['ready', 'preparing'].includes(report.state)) return later;
    const seen = report.state === 'ready' ? await call('device.observe', { sessionId: id, maxNodes: FIRST_SCREEN_NODES }).catch(() => null) : null;
    // The reading is its header and one line per element.
    if (seen?.text?.includes('\n')) return `Primeira tela (não precisa ler de novo):\n${seen.text}`;
    if (Date.now() >= stop) return `${report.state === 'preparing' ? 'O controle da tela ainda está abrindo' : 'O app abriu, mas a tela ainda está vazia'}. ${later}`;
    await sleep(pollMs);
  }
}

/**
 * Waits for the session to be ready, failed or out of time; returns the line that tells the agent what happened and what to use next.
 * @param {string} id @param {number} seconds @param {number} pollMs @param {Call} call @param {{ session?: any }} [seen] the session as last read
 */
export async function waitFor(id, seconds, pollMs, call, seen = {}) {
  const end = Date.now() + seconds * 1000;
  /** @type {any} */
  let session;
  for (;;) {
    session = (await call('session.list', {})).find((/** @type {any} */ item) => item.id === id);
    if (!session) return `Sessão ${id} não encontrada. Veja sessions_list.`;
    seen.session = session;
    if (isReady(session) || notOpened(session) || isBuiltOnly(session) || FAILED_STATES.has(session.state) || Date.now() >= end) break;
    await sleep(pollMs);
  }
  const url = sessionUrl(session);
  if (isReady(session)) return `Sessão ${id}: pronta${url ? ` em ${url}` : ''}. ${await firstScreen(id, end, pollMs, call)}`;
  if (notOpened(session)) return `Sessão ${id}: ${notOpenedText(session)}. Veja a tela com device_observe e os erros com session_summary session="${id}".`;
  if (isBuiltOnly(session)) return `Sessão ${id}: app compilado, mas não foi instalado nem aberto num aparelho. Veja session_artifact para o arquivo e devices_list para os aparelhos.`;
  if (FAILED_STATES.has(session.state)) {
    const reason = session.reason ? ` ${/** @type {Record<string, string>} */ (errorMessages)[session.reason] ?? session.reason}${session.reasonDetail ? ` Causa: ${session.reasonDetail}` : ''}` : '';
    return `Sessão ${id}: ${session.state}.${reason} Veja a causa em session_summary session="${id}".`;
  }
  const opening = session.state === 'RUNNING' && session.readiness === 'HTTP_READY';
  return `Sessão ${id}: ${opening ? `o servidor responde${url ? ` em ${url}` : ''} e o app ainda está abrindo` : `ainda subindo (${session.state})`}. Chame session_run com session="${id}" para continuar esperando.`;
}
