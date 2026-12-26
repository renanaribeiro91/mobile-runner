// @ts-check
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { Stop } from '../../request/question/ask.mjs';
import { PLAN_ROUNDS } from './plan-and-start.constants.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call */

/** @param {any} item @returns {string} */
function pendingText(item) {
  const action = item.action;
  if (action?.kind === 'stop-session') return `${item.message} Outra sessão usa isso: pare-a com session_stop session="${action.sessionId}" só se ela não for mais necessária, e chame session_run de novo.`;
  return item.message ?? item.id;
}

const pendingLine = (/** @type {any} */ item) => `- ${pendingText(item)}`;
const isPending = (/** @type {any} */ item) => !['ok', 'warn'].includes(item.status);

/** Installs what the Runner can install; anything that needs the person or the agent's decision stops the run. @param {any} item @param {Call} call */
async function install(item, call) {
  const { installId, version } = item.action;
  let done;
  try { done = await call('doctor.install', { id: installId, ...(version ? { version } : {}), wait: true }); }
  catch (error) {
    if (/** @type {any} */ (error)?.code !== 'CONFIRMATION_REQUIRED') throw error;
    throw new Stop(`Instalar ${installId} precisa da aprovação da pessoa na janela do Runner. ${/** @type {any} */ (error).reason ?? ''} Depois use prerequisite_install com id ${installId} e confirm igual ao código.`.trim());
  }
  if (done.status === 'failed') throw new Stop(`Não foi possível instalar ${installId}: ${/** @type {Record<string, string>} */ (errorMessages)[done.code] ?? done.code ?? 'falha na instalação'}`);
  if (done.status === 'waiting') throw new Stop(`${installId}: a pessoa precisa concluir o instalador do sistema que o Runner abriu; depois chame session_run de novo.`);
  if (done.status !== 'installed') throw new Stop(`${installId} ainda está instalando. Chame session_run de novo para continuar.`);
}

/** Plans until nothing is missing, installing what the Runner can, and starts the session. @param {any} intent @param {Call} call */
export async function planAndStart(intent, call) {
  /** @type {any} */
  let report;
  for (let round = 0; round <= PLAN_ROUNDS; round += 1) {
    report = await call('session.plan', intent);
    // The core says when this is exactly a session already in progress: that one is the answer, not a second one.
    if (report.running) return { id: report.running.id, existing: true };
    if (report.status === 'READY') return call('session.start', { intent, planDigest: report.planDigest });
    if (round === PLAN_ROUNDS) break;
    const pending = report.items.filter(isPending);
    const manual = pending.filter((/** @type {any} */ item) => item.action?.kind !== 'install-tool');
    if (manual.length) throw new Stop(`Falta antes de rodar:\n${manual.map(pendingLine).join('\n')}`);
    for (const item of pending) await install(item, call);
  }
  throw new Stop(`O plano ainda tem pendências depois de ${PLAN_ROUNDS} tentativas:\n${report.items.filter(isPending).map(pendingLine).join('\n')}`);
}
