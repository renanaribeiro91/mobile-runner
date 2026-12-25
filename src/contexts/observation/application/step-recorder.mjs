// @ts-check
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sanitizeLogEvent } from '../../../shared/text/sanitize.mjs';
import { happenedAt } from '../domain/logs/event-time.mjs';
import { buildSteps, stepsDocument } from '../domain/report/step-by-step.mjs';

/** The page and the log hand over what happened a moment after it did. */
const SETTLE_MS = 900;
const BODIES_READ = 20;
const MAX_STEPS = 5000;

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
    const failed = events.filter(event => event.channel === 'http' && (event.detail?.failed || event.detail?.status >= 400)).slice(0, BODIES_READ);
    const bodies = Object.fromEntries(await Promise.all(failed.map(async event => {
      const text = (await readBody(root, event.id).catch(() => null))?.response?.text ?? '';
      let short = text; try { short = JSON.stringify(JSON.parse(text)); } catch { /* not JSON: as it came */ }
      return [event.id, sanitizeLogEvent({ message: short }).message];
    })));
    const built = buildSteps({ steps, logs: events, from, to, platform: state.platform, bodies });
    const file = path.join(path.dirname(video), `${path.basename(video, path.extname(video))}.md`);
    const session = { ...state, stage: state.stageName ?? state.stage, device: state.device?.name, sourceMode: state.intent?.sourceMode, ref: state.intent?.ref, branch: state.commit?.branch };
    await writeFile(file, stepsDocument({ session, project: state.repositoryId ? await projectName(state.repositoryId) : '', video: path.basename(video), ...built, lengthMs: to - from }), { mode: 0o600 });
    return file;
  }

  return { start, note, end, save, drop, active: (/** @type {string} */ sessionId) => active.has(sessionId) };
}
