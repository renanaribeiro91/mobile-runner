import { isRunning, mainStatus } from '../../../../../../../src/shared/domain/sessions/states/session-states.mjs';
import { TERMINAL_STATES } from '../../../../../../../src/shared/domain/sessions/states/session-states.constants.mjs';

/** A session in one of these states changes no more: its logs are read once, not polled. */
export const terminalStates = TERMINAL_STATES;

/** What the person sees as the session's state: the app closed or the device gone on the device itself outweighs "Em execução", and an app that is not open on the device yet shows the step it is in. */
export const statusOf = (session: { state: string; platform?: string; readiness?: string; appStatus?: string }): [string, string | undefined] => {
  if (isRunning(session)) {
    if (session.appStatus === 'CLOSED') return ['App fechado', 'warn'];
    if (session.appStatus === 'DEVICE_LOST') return ['Aparelho desconectado', 'warn'];
    if (session.appStatus === 'PAGE_STOPPED') return ['A página do app parou', 'warn'];
    if (session.platform && session.platform !== 'web' && session.appStatus !== 'OPEN') return session.readiness === 'ARTIFACT_READY' ? ['App gerado', 'warn'] : ['Abrindo o app', 'warn'];
  }
  return mainStatus[session.state] ?? [session.state, undefined];
};
