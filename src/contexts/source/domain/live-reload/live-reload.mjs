// @ts-check
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { TERMINAL_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { LIVE_RELOAD_CODES } from './live-reload.constants.mjs';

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
  const recovered = session.liveIssue === LIVE_RELOAD_CODES.noFirstScreen && Number(session.deviceRequests) > 0;
  if (session.liveIssue && !recovered) return { state: 'FAILED', code: session.liveIssue, action: 'restart' };
  if (session.live === 'ACTIVE') return { state: 'ACTIVE' };
  return isRunning(session) ? { state: 'UNAVAILABLE', code: session.sourceMode === 'ref' ? LIVE_RELOAD_CODES.branch : LIVE_RELOAD_CODES.noRoute } : { state: 'CONFIGURED' };
}
