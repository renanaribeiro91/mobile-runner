// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { killTree } from '../../../../../../shared/process/termination/kill-tree.mjs';
import { SESSION_CLOSE_MS, PARKED_MS } from './wda-parking.constants.mjs';

/** @typedef {import('../client/wda-agent.d.mts').Agent} Agent */

/** The agent a session let go of, one per device: the next session on the same device and build takes it over instead of opening another (about two minutes over Wi-Fi). It closes by itself once nobody uses that device's agent. Still recorded in the child registry, so quitting the Runner ends it. */
export const parked = /** @type {Map<string, Agent>} */ (new Map());

/** The agents closing now, by device: a new one waits, or the old one's goodbye would close it. */
export const closing = /** @type {Map<string, Promise<void>>} */ (new Map());

/** The runner app closes before the xcodebuild that hosts it is killed: killed first, the agent can take SpringBoard down with it. */
export async function discard(/** @type {Partial<Agent>} */ agent) {
  await Promise.race([agent.closeApp?.().catch(() => {}), delay(SESSION_CLOSE_MS, undefined, { ref: false })]);
  // The end of the process closes its forwards (`watch`).
  if (agent.child?.pid) { await killTree(agent.child.pid).catch(() => {}); return; }
  await agent.forwarded?.close().catch(() => {}); await agent.forwardedScreen?.close().catch(() => {});
}

function endParked(/** @type {string} */ id) {
  const agent = parked.get(id);
  if (!agent) return closing.get(id);
  parked.delete(id); clearTimeout(agent.timer);
  const ended = discard(agent).finally(() => { if (closing.get(id) === ended) closing.delete(id); });
  closing.set(id, ended);
  return ended;
}

export function park(/** @type {string} */ id, /** @type {Agent} */ agent) {
  parked.set(id, agent);
  const look = () => { agent.timer = setTimeout(() => { if (parked.get(id) !== agent) return; if (agent.inUse?.()) look(); else void endParked(id); }, agent.parkedMs ?? PARKED_MS).unref(); };
  look();
}

/** The agent a previous session on this device left running, only if it is the same build and still answers ready; otherwise it is ended. */
export async function takeParked(/** @type {string} */ id, /** @type {string} */ xctestrun) {
  await closing.get(id);
  const kept = parked.get(id);
  if (!kept) return undefined;
  parked.delete(id); clearTimeout(kept.timer);
  const status = kept.xctestrun === xctestrun ? await kept.client.status().catch(() => undefined) : undefined;
  if (status?.ready === true) return kept;
  await discard(kept);
  return undefined;
}

/** Whoever opens an agent on this device now waits for this one to be left there and takes it over, instead of opening a second. */
export function announceLeaving(/** @type {string} */ id, /** @type {Promise<unknown>} */ goodbye) {
  if (closing.has(id)) return;
  const parking = goodbye.then(() => {}).finally(() => { if (closing.get(id) === parking) closing.delete(id); });
  closing.set(id, parking);
}

/** Leaves the agent for the next session on the device. */
export async function leaveParked(/** @type {string} */ id, /** @type {Agent} */ agent) {
  const old = parked.get(id);
  if (old) { parked.delete(id); clearTimeout(old.timer); }
  park(id, agent);
  void agent.done.then(() => { if (parked.get(id) === agent) { parked.delete(id); clearTimeout(agent.timer); } });
  // Both share the runner app: only the old one's process goes.
  if (old && old !== agent) await discard({ ...old, closeApp: undefined });
}

/** Ends now every agent nobody uses, without waiting its time: the person turned the control off. */
export const releaseIdleAgents = () => Promise.all([...parked].filter(([, agent]) => !agent.inUse?.()).map(([id]) => endParked(id)));

/** Ends every agent left running for the next session. */
export const releaseParkedAgents = () => Promise.all([...new Set([...parked.keys(), ...closing.keys()])].map(id => endParked(id)));
