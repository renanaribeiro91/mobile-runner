// @ts-check
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { happenedAt } from '../../domain/logs/time/event-time.mjs';
import { buildSteps } from '../../domain/report/steps/step-by-step.mjs';
import { stepsDocument } from '../../domain/report/steps/steps-document.mjs';
import { failedRequest } from '../logs/log-query.mjs';
import { ASSET } from '../../domain/report/steps/step-by-step.constants.mjs';
import { parseHttp } from '../../domain/report/session/session-report.mjs';
import { SETTLE_MS, BODIES_READ, MAX_STEPS } from './step-recorder.constants.mjs';

/**
 * Writes the step by step of a video beside it, for whoever records: the Gravar button and the agent. Nothing is kept, and nothing is asked of the phone, while no video asks for it.
 * @param {{ read: (id: string) => Promise<{ root: string, state: any }>, logs: (query: object) => Promise<any[]>, readBody: (root: string, id: string) => Promise<any>, projectName: (id: string) => Promise<string>,
 *   watchPhone?: (state: any, note: (step: any) => void) => () => void, settleMs?: number, now?: () => number }} deps
 */
export function createStepRecorder({ read, logs, readBody, projectName, watchPhone = () => () => {}, settleMs = SETTLE_MS, now = Date.now }) {
  /** @type {Map<string, { from: number, to?: number, steps: any[], unwatch: () => void }>} */
  const active = new Map();

  const drop = (/** @type {string} */ sessionId) => { active.get(sessionId)?.unwatch(); active.delete(sessionId); };

  async function start(/** @type {string} */ sessionId) {
    drop(sessionId);
    const entry = { from: now(), steps: /** @type {any[]} */ ([]), unwatch: () => {} };
    active.set(sessionId, entry);
    const { state } = await read(sessionId);
    if (active.get(sessionId) === entry) entry.unwatch = watchPhone(state, step => { if (entry.steps.length < MAX_STEPS) entry.steps.push({ at: now(), ...step }); });
  }

  /** A step the page told, dated by how long ago the page saw it. @param {string} sessionId @param {any} event */
  function note(sessionId, event) {
    const entry = active.get(sessionId);
    if (!entry || entry.steps.length >= MAX_STEPS) return;
    const { kind: _kind, t: _t, age, ...step } = event;
    // The session says the app is closed each time anything about it changes.
    if (step.action === 'closed' && entry.steps.at(-1)?.action === 'closed') return;
    entry.steps.push({ ...step, at: happenedAt({ age }, now()) });
  }

  /** The video stopped: nothing after this moment counts, whenever the file is ready. @param {string} sessionId */
  function end(sessionId) { const entry = active.get(sessionId); if (entry) entry.to ??= now(); }

  /** What each request of the recording sent and received, by id, one file at a time; the ones that failed come first, so the limit never leaves them out. @param {string} root @param {any[]} events */
  async function exchangesOf(root, events) {
    const told = events.filter(event => event.channel === 'http' && !ASSET.test(parseHttp(event.message)?.path ?? '')).sort((a, b) => Number(failedRequest(b)) - Number(failedRequest(a))).slice(0, BODIES_READ);
    /** @type {Record<string, { url?: string, request?: string, response?: string }>} */
    const exchanges = {};
    for (const event of told) {
      const record = await readBody(root, event.id).catch(() => null);
      if (record) exchanges[event.id] = { url: record.url, request: record.request?.text, response: record.response?.text };
    }
    return exchanges;
  }

  /** Saves the steps beside `video`, with its name; undefined when this recording did not ask for them. @param {string} sessionId @param {string} video @returns {Promise<string | undefined>} */
  async function save(sessionId, video) {
    const entry = active.get(sessionId);
    if (!entry) return undefined;
    end(sessionId);
    await new Promise(resolve => setTimeout(resolve, settleMs));
    // A new recording may have started meanwhile: only this one ends here.
    if (active.get(sessionId) === entry) drop(sessionId);
    const { from, to = now(), steps } = entry;
    const { root, state } = await read(sessionId);
    const events = await logs({ sessionId, since: new Date(from).toISOString(), until: new Date(to).toISOString() }).catch(() => []);
    const exchanges = await exchangesOf(root, events);
    const built = buildSteps({ steps, logs: events, from, to, platform: state.platform, exchanges });
    const file = path.join(path.dirname(video), `${path.basename(video, path.extname(video))}.md`);
    const session = { ...state, stage: state.stageName ?? state.stage, device: state.device?.name, sourceMode: state.intent?.sourceMode, ref: state.intent?.ref, branch: state.commit?.branch };
    await writeFile(file, stepsDocument({ session, project: state.repositoryId ? await projectName(state.repositoryId) : '', video: path.basename(video), ...built, lengthMs: to - from }), { mode: 0o600 });
    return file;
  }

  return { start, note, end, save, drop, active: (/** @type {string} */ sessionId) => active.has(sessionId) };
}
