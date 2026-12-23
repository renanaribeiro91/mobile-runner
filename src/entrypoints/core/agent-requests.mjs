import { agentValidators, controlValidators, validators } from '../../../electron/ipc-schemas.mjs';
import { evidencePayloads } from '../../contexts/observation/application/evidence.mjs';

const AGENT_ACTIVITY = { 'session.capture': ['capture', 'Tirou um print da tela'], 'session.evidence': ['evidence', 'Montou a pasta de evidências'], 'session.stop': ['stop', 'Parou a sessão'] };

/** A request that came from an agent: checked, written in the session's log and answered. */
export function createAgentRequests(core) {
  // Agents reach the core over the local socket: same handlers, same payload schemas as the window.
  async function handleAgentRequest(channel, payload) {
    if (!(agentValidators[channel] ?? validators[channel] ?? evidencePayloads[channel] ?? controlValidators[channel])?.(payload)) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
    const [verb, text] = channel === 'session.record' ? (payload.action === 'start' ? ['record_start', 'Começou a gravar o vídeo da tela'] : ['record_stop', 'Parou a gravação do vídeo']) : AGENT_ACTIVITY[channel] ?? [];
    const started = Date.now();
    const note = ok => verb && core.notes.activityLog(payload.sessionId, { channel: 'activity', severity: ok ? 'info' : 'warn', message: text, ts: new Date().toISOString(),
      detail: { verb, ok, ms: Date.now() - started } }).catch(() => {});
    // Stopping closes the session's log, so its line goes in first.
    if (verb === 'stop') await note(true);
    let result;
    try { result = await core.handleRequest(channel, payload, 'agent'); } catch (error) { if (verb !== 'stop') await note(false); throw error; }
    if (verb && verb !== 'stop') await note(true);
    if (['logs.query', 'logs.summary', 'session.request'].includes(channel)) result = await core.logs.withOrigins(payload.sessionId, result);
    // Agents need the device id (Appium, adb) that the window never sees.
    return channel === 'session.list' ? result.map(session => ({ ...session, deviceId: core.sessions.coordinator.get(session.id)?.device?.id })) : result;
  }

  return { handleAgentRequest };
}
