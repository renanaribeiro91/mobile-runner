import { reportFacts } from '../../../../src/contexts/observation/domain/session-report.mjs';
import { isUncertain } from '../../../../src/shared/domain/session-states.mjs';
import { messageFor } from '../../runner-error';
import type { Session } from './session.types';

/** How far the app is, in words; empty when the state already says it all. */
export function readiness(session: Session) {
  if (session.state === 'APP_READY') return session.platform === 'web' ? 'Pronto no navegador' : 'Tela carregada';
  if (session.state === 'RUNNING') {
    if (session.platform !== 'web' && session.readiness === 'ARTIFACT_READY') return 'App gerado — instale ou abra num aparelho';
    if (session.platform !== 'web' && session.readiness === 'APP_LAUNCHED') return `Aberto no ${session.device || 'aparelho'}`;
    if (session.platform === 'web' && ['HTTP_READY', 'REMOTE_HTTP_READY'].includes(session.readiness ?? '') && session.appReady !== 'FAILED') return 'Abrindo a tela…';
  }
  return '';
}
/** Why the session did not get there. */
export function failureOf(session: Session) {
  if (!isUncertain(session) && session.state !== 'FAILED' && session.state !== 'BLOCKED') return '';
  return `${messageFor(session.reason ?? 'CORE_FAILURE')}${session.reasonDetail ? ` Causa: ${session.reasonDetail}` : ''}`;
}

/** What stopping does to the app: a session's app depends on the Runner and leaves the device; only the Install screen leaves an app that works alone. */
export function stopEffect(session?: Session) {
  if (!session || session.platform === 'web') return 'o app para de rodar no navegador.';
  return 'o app sai do aparelho, porque ele depende do Runner (só o app instalado pela tela Instalar funciona sem ele). O emulador ou simulador que o Runner ligou é desligado, se nenhuma outra sessão o usa.';
}

export const when = (at?: string) => at ? new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
export const whenFull = (at?: string) => at ? new Date(at).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' }) : undefined;
export const sessionDetails = (session: Session, project: string, stage: string) =>
  reportFacts({ ...session, stage, device: session.device, branch: session.commit?.branch }, { project });

export const namesText = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0] ?? '';
