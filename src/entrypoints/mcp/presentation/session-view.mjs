// @ts-check
import { kindLabel, sessionCode } from '../../../contexts/projects/domain/version-label.mjs';
import { APP_STATUS_NOTICES, APP_STATUS_OPS } from '../../../contexts/sessions/domain/app-status.mjs';
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { LIVE_STATES, isRunning } from '../../../shared/domain/sessions/session-states.mjs';
import { logLine, unmappedNote } from './log-text.mjs';
import { notOpenedText } from '../run/wait-for-session.mjs';
import { isEnded, isLive } from '../request/sessions.mjs';
import { compact } from '../server/tool-kit.mjs';

/** Whether the app is open, from what the Runner follows on each platform: the browser check, or the app on the device. @param {any} session @param {string | undefined} url */
function appText(session, url) {
  const at = url ? `; endereço ${url}` : '';
  const problem = appView(session);
  if (!LIVE_STATES.has(session.state)) return 'a sessão não está mais em execução';
  if (problem) return `${problem.message}${problem.action ? ` Para resolver: ${problem.action}.` : ''}`;
  if (session.state === 'APP_READY') return `pronto${url ? ` em ${url}` : ''}`;
  if (session.appReady === 'FAILED') return `${notOpenedText(session)}${at}`;
  if (session.appStatus === 'OPEN') return `aberto em ${session.device ?? 'aparelho'}${at}`;
  if (session.readiness === 'ARTIFACT_READY') return 'gerado, sem abrir em um aparelho';
  return url ? `ainda abrindo em ${url}` : 'ainda abrindo';
}
/** @param {any} session @param {any} summary */
export function summaryText(session, summary, code) {
  const url = session.serverUrl ?? (session.port ? `http://localhost:${session.port}` : undefined);
  const { phase, navigations } = summary;
  return [`Sessão ${session.id}: ${session.state}${session.reason ? ` (${session.reason}${session.reasonDetail ? `: ${session.reasonDetail}` : ''})` : ''}`, ...code, phase ? `Etapa: ${phase.message}` : '',
    session.liveReload ? `Live Reload: ${session.liveReload.state}${session.liveReload.code ? ` (${errorMessages[session.liveReload.code] ?? session.liveReload.code})` : ''}` : '',
    `App: ${appText(session, url)}`,
    session.sourcePath ? `Pasta do projeto: ${session.sourcePath}` : '', `Eventos no período: ${summary.total}${summary.from ? ` (de ${summary.from.slice(11, 19)} a ${summary.to.slice(11, 19)})` : ''}`, `Por origem: ${JSON.stringify(summary.byChannel)}`, `Por nível: ${JSON.stringify(summary.bySeverity)}`,
    navigations.count ? `O app carregou página ${navigations.count} ${navigations.count === 1 ? 'vez' : 'vezes'} no período (recarga incluída). Última: ${logLine(navigations.last)}` : 'O app não carregou página nova no período.',
    '', 'Últimos erros do console:', ...(summary.consoleErrors.length ? [...summary.consoleErrors.map((/** @type {any} */ event) => logLine(event)), unmappedNote(summary.consoleErrors).trim()].filter(Boolean) : ['(nenhum)']),
    '', 'Requisições com erro (status 400 ou mais, ou que falharam):', ...(summary.failedRequests.length ? summary.failedRequests.map((/** @type {any} */ event) => logLine(event)) : ['(nenhuma)']),
    ...(summary.lastId ? ['', `Último id: ${summary.lastId} (use em since para ler só o que vier depois)`] : [])].filter((line, index, all) => line !== '' || all[index - 1] !== '').join('\n');
}
/** Which code each part of the running app comes from: the app itself, each linked project and what the app still takes from the published address. A folder with changes of its own says how many. @param {any} session @param {any[]} sessions @param {(channel: string, payload: object) => Promise<any>} call */
export async function codeLines(session, sessions, call) {
  const live = isLive(session), local = session.sourceMode !== 'ref';
  const changesOf = async (/** @type {string} */ id) => { const count = (await call('git.branches', { repositoryId: id }).catch(() => null))?.changes; return count ? ` · ${count} ${count === 1 ? 'arquivo alterado' : 'arquivos alterados'} na pasta` : ''; };
  const links = linksView(session, sessions) ?? [];
  const [own, options, ...linked] = await Promise.all([live && local ? changesOf(session.repositoryId) : '', live ? call('session.options', { repositoryId: session.repositoryId, ...(local ? { sourceMode: 'local' } : { sourceMode: 'ref', ref: session.ref }) }).catch(() => null) : null,
    ...links.map(async (/** @type {any} */ link) => `Ligado ${link.project}: ${link.source}${link.code ? ` · ${link.code}` : ''}${live && link.session && sessions.find(item => item.id === link.session)?.sourceMode !== 'ref' ? await changesOf(link.project) : ''}${link.reason ? ` (${link.reason})` : ''}`)]);
  const code = codeView(session).code, asked = options?.contract?.requires?.length ?? 0;
  return [code ? `Código: ${code}${own}` : '', ...linked, asked > links.length ? `${asked - links.length} de ${asked} projetos que o app usa vêm do endereço publicado, não do código desta máquina.` : ''].filter(Boolean);
}
/** @param {{ state: string, code?: string, action?: string } | undefined} live */
const liveReloadView = live => live && compact({ state: live.state, reason: live.code, message: errorMessages[live.code ?? ''], action: live.action });
/** What is wrong with the app on the device, with the op that fixes it: the same notice the window shows. @param {any} session */
const appView = session => {
  const [, code] = (isRunning(session) && session.appStatus !== 'OPEN' && APP_STATUS_NOTICES[session.appStatus]) || [];
  return code && compact({ status: session.appStatus, message: errorMessages[code], action: APP_STATUS_OPS[session.appStatus] && `device_app ${APP_STATUS_OPS[session.appStatus]}` });
};
/** The code a session runs, in the one format every screen uses; the same for `sessions_list` and `session_summary`. @param {any} session */
const codeView = session => ({ version: session.appVersion ? `v${session.appVersion}` : undefined, code: sessionCode(session) || undefined });
/** Each linked project of a session: its own code (with branch and commit, from the session that serves it) or the published address. @param {any} session @param {any[]} sessions */
const linksView = (session, sessions) => session.links?.map((/** @type {any} */ link) => compact({ project: link.repositoryId, source: link.source === 'published' ? 'publicado' : 'código local', session: link.source === 'published' ? undefined : link.sessionId,
  code: link.source === 'published' ? undefined : sessionCode(sessions.find(item => item.id === link.sessionId) ?? {}) || undefined, reason: link.fallbackReason }));
/** @param {any} session @param {any[]} [sessions] */
export const sessionView = (session, sessions = []) => compact({ id: session.id, project: session.repositoryId, environment: session.stage, platform: session.platform, variant: session.variant, state: session.state, kind: kindLabel(session),
  reason: session.reason, branch: session.commit?.branch, ...codeView(session), commit: session.commitSha, url: session.serverUrl ?? (session.port ? `http://localhost:${session.port}` : undefined), port: session.port, remoteUrl: session.remoteUrl,
  folder: session.sourcePath, device: session.device, deviceId: session.deviceId, artifact: session.artifact, links: linksView(session, sessions), liveReload: liveReloadView(session.liveReload), app: appView(session), startedAt: session.createdAt });
/** What a session tool reads from: the sessions that run, and failing those the ones that ended (their logs, evidence and files stay). */
export const LIVE_THEN_ENDED = [isLive, isEnded];
