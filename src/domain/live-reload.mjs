// @ts-check
import { TERMINAL_STATES } from './session-states.mjs';

/** Why a session has no Live Reload, or what broke it while it ran: codes with a phrase in the error catalog. */
export const LIVE_RELOAD_CODES = Object.freeze({ branch: 'LIVE_RELOAD_BRANCH_APP', noRoute: 'LIVE_RELOAD_NO_ROUTE', expired: 'DEVICE_ROUTE_EXPIRED', noFirstScreen: 'APP_FIRST_SCREEN_TIMEOUT' });

/**
 * The state of a session's Live Reload, one answer for the window and the agent. CONFIGURED: it will run, the app is not up yet. ACTIVE: the app loads from this computer.
 * UNAVAILABLE: this session has none, with the reason (a Branch app is complete on the device; the project has no web server for the environment, so the app is installed packaged).
 * FAILED: it was running and stopped working, with the reason and the action that brings it back (`restart`: stop the session and start it again). An ended or stopping session has none.
 * `liveIssue` is what the core recorded when the route closed or the app never asked for its first screen; an app that did ask afterwards is not failed.
 * @param {{ state?: string, sourceMode?: string, live?: string, liveIssue?: string, deviceRequests?: number }} session
 * @returns {{ state: 'CONFIGURED' | 'ACTIVE' | 'UNAVAILABLE' | 'FAILED', code?: string, action?: 'restart' } | undefined}
 */
export function liveReloadOf(session) {
  if (TERMINAL_STATES.has(session.state ?? '') || ['STOPPING', 'STOP_FAILED'].includes(session.state ?? '')) return undefined;
  if (session.sourceMode === 'ref') return { state: 'UNAVAILABLE', code: LIVE_RELOAD_CODES.branch };
  const recovered = session.liveIssue === LIVE_RELOAD_CODES.noFirstScreen && Number(session.deviceRequests) > 0;
  if (session.liveIssue && !recovered) return { state: 'FAILED', code: session.liveIssue, action: 'restart' };
  if (session.live === 'ACTIVE') return { state: 'ACTIVE' };
  return ['RUNNING', 'APP_READY'].includes(session.state ?? '') ? { state: 'UNAVAILABLE', code: LIVE_RELOAD_CODES.noRoute } : { state: 'CONFIGURED' };
}
