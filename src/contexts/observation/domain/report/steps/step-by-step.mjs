// @ts-check
import { safe } from '../../logs/privacy/private-text.mjs';
import { ANALYTICS, ANALYTICS_PATH } from '../analytics/analytics-events.constants.mjs';
import { analyticsEvents, eventOf } from '../analytics/analytics-events.mjs';
import { parseHttp } from '../session/session-report.mjs';
import { analyticsNote, answerNote } from './step-notes.mjs';
import { CAUSED_MS, SLACK_MS, SAME_MS, REQUESTS_SHOWN, PLACES, ASSET, CLOSED_MS } from './step-by-step.constants.mjs';

/**
 * One thing the person did or the phone showed while a video was recorded, `at` the moment (ms).
 * @typedef {{ at: number, action: string, name?: string, link?: boolean, on?: boolean, chosen?: boolean, place?: string, answer?: string, title?: string, alert?: string, data?: unknown }} Step
 * @typedef {import('./step-notes.mjs').Note} Note
 * What the app sent and received in a request. @typedef {{ url?: string, request?: string, response?: string }} Exchange
 * @typedef {{ at: number, title: string, notes: Note[], failed: boolean }} Entry
 */

const quoted = (/** @type {string | undefined} */ text, fallback = '') => safe(text) ? `“${safe(text)}”` : fallback;
/** Minute and second of the video. @param {number} ms */
export const moment = ms => { const seconds = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; };
const lasted = (/** @type {number} */ ms) => ms >= 1000 ? `${(ms / 1000).toFixed(1).replace('.', ',').replace(',0', '')} s` : `${ms} ms`;

/** @param {Step} step @returns {string | undefined} */
function titleOf(step) {
  if (step.action === 'keys') return 'Digitou em um teclado mostrado na tela';
  if (step.action === 'tap') return `Tocou em ${quoted(step.name, 'um botão sem nome')}`;
  if (step.action === 'fill') return `${step.chosen ? 'Escolheu uma opção em' : 'Preencheu'} ${quoted(step.name, 'um campo sem nome')}`;
  if (step.action === 'check') return `${step.on ? 'Marcou' : 'Desmarcou'} ${quoted(step.name, 'uma opção sem nome')}`;
  if (step.action === 'away') return step.place ? `Abriu ${PLACES[/** @type {'other'} */ (step.place)] ?? PLACES.other}` : 'Saiu do app';
  if (step.action === 'permission') return `O app pediu uma permissão${step.name ? ` (${safe(step.name)})` : ''}${step.answer === 'granted' ? ': permitida' : step.answer === 'denied' ? ': negada' : ''}`;
  if (step.action === 'notification') return `Chegou uma notificação do app${step.name ? `: ${quoted(step.name)}` : ''}`;
  if (step.action === 'closed') return 'O app fechou sozinho';
  if (step.action === 'frozen') return 'O app travou';
  return undefined;
}

/** A step being told: what it caused joins it as the logs are read. @typedef {Entry & { requests: Map<string, any>, seen: Set<string>, step?: Step }} OpenEntry */

/** @returns {OpenEntry} */
const newEntry = (/** @type {number} */ at, /** @type {string} */ title, /** @type {Step} */ step, failed = false) => ({ at, title, notes: [], failed, requests: new Map(), seen: new Set(), step });
const note = (/** @type {OpenEntry} */ entry, /** @type {Note} */ line) => { const key = typeof line === 'string' ? line : line.text + line.object; if (!entry.seen.has(key)) { entry.seen.add(key); entry.notes.push(line); } };
const noteAnalytics = (/** @type {OpenEntry} */ entry, /** @type {import('../analytics/analytics-events.mjs').AnalyticsEvent} */ event, logged = true) => note(entry, analyticsNote(event, logged));
const retitle = (/** @type {OpenEntry} */ entry, /** @type {Step} */ step) => { entry.step = step; entry.title = /** @type {string} */ (titleOf(step)); };

/** What the person did, one entry each; what the screen showed after it is a note of the same entry. @param {Step[]} steps @param {number} from @param {string} [platform] */
function entriesOf(steps, from, platform) {
  /** @type {OpenEntry[]} */
  const entries = [];
  /** @type {OpenEntry | undefined} */
  let away;
  for (const step of steps) {
    const last = entries.at(-1);
    if (step.action === 'screen') { if (last) { if (step.title) note(last, `Abriu a tela ${quoted(step.title)}`); if (step.alert) note(last, `Na tela: ${quoted(step.alert)}`); } continue; }
    if (step.action === 'analytics') { if (last) noteAnalytics(last, { name: step.name ?? '', data: eventOf(step.data)?.data }, false); continue; }
    if (step.action === 'back') { if (away) { note(away, `Voltou ao app em ${moment(step.at - from)}`); away = undefined; } continue; }
    if (step.action === 'away') {
      // A browser window left behind another says nothing about the app; and a phone tells the same exit in more than one way.
      if (platform === 'web' && !step.place) continue;
      if (away) { if (step.place && (!away.step?.place || away.step.place === 'other')) retitle(away, step); continue; }
    }
    const twin = ['permission', 'notification', 'closed'].includes(step.action) && entries.findLast(entry => entry.step?.action === step.action && step.at - entry.at < (step.action === 'closed' ? CLOSED_MS : SAME_MS));
    if (twin) { if (step.answer && !twin.step?.answer) retitle(twin, step); continue; }
    if (step.action === 'keys' && last?.step?.action === 'keys') continue;
    const title = titleOf(step);
    if (!title) continue;
    const entry = newEntry(step.at, title, step, ['closed', 'frozen'].includes(step.action));
    entries.push(entry);
    if (step.action === 'away') away = entry;
  }
  return entries;
}

/** Joins a request to the step that caused it; false when it says nothing about the steps. */
function addRequest(/** @type {OpenEntry[]} */ entries, /** @type {any} */ log, /** @type {any} */ http, /** @type {{ at: number, began: number, cause?: OpenEntry, exchange?: Exchange }} */ { at, began, cause, exchange }) {
  const bad = !/^[123]/.test(http.status), host = String(log.detail?.host ?? '').replace(/:\d+$/, '');
  const service = ANALYTICS.test(host), events = service || ANALYTICS_PATH.test(http.path) ? analyticsEvents(exchange?.url?.split('?')[1] ?? http.query, exchange?.request) : [];
  if (service || (events.length && !bad)) { if (!cause || !events.length) return false; for (const event of events) noteAnalytics(cause, event); return true; }
  if (http.method === 'OPTIONS' || ASSET.test(http.path) || (!cause && !bad)) return false;
  let owner = cause ?? entries.findLast(entry => entry.step?.action === 'alone' && entry.at <= at);
  if (!owner) { owner = newEntry(began, 'O app fez uma chamada sozinho, e ela falhou', { at: began, action: 'alone' }, true); entries.push(owner); }
  const key = `${http.method} ${http.path} ${http.status}`, same = owner.requests.get(key);
  if (same) { same.times += 1; same.ms = Number(http.ms ?? same.ms); same.body ||= exchange?.response; } else owner.requests.set(key, { ...http, ms: http.ms === undefined ? undefined : Number(http.ms), times: 1, bad, body: exchange?.response });
  if (bad) owner.failed = true;
  return true;
}

/** Joins the logs of the recording to the steps that caused them; answers how many had something to say. */
function addLogs(/** @type {OpenEntry[]} */ entries, /** @type {any[]} */ logs, /** @type {Record<string, Exchange>} */ exchanges) {
  let used = 0;
  for (const log of logs) {
    const at = Date.parse(log.ts);
    const http = log.channel === 'http' ? parseHttp(log.message) : null;
    const began = at - Number(http?.ms ?? 0);
    const cause = entries.findLast(entry => entry.at <= began + SLACK_MS && began - entry.at <= CAUSED_MS);
    if (http) used += Number(addRequest(entries, log, http, { at, began, cause, exchange: exchanges[log.id] }));
    else if (log.channel === 'console' && ['error', 'fatal'].includes(log.severity) && cause && !/^Failed to load resource/i.test(log.message)) {
      note(cause, `Erro no app: ${safe(log.message.split('\n')[0]).slice(0, 200)}`); cause.failed = true; used += 1;
    }
  }
  return used;
}

/** A tap that did nothing on something without a name is not a step. */
const tells = (/** @type {OpenEntry} */ { step, requests, notes }) => step?.action !== 'tap' || step.link || safe(step.name) || requests.size || notes.length;

/** @returns {Note[]} */
function requestLines(/** @type {Map<string, any>} */ requests) {
  /** @type {Note[]} */
  const lines = [...requests.values()].slice(0, REQUESTS_SHOWN).flatMap(item => [
    `${item.method} ${safe(item.path)} ${item.status}${item.ms === undefined ? '' : `, ${lasted(item.ms)}`}${item.times > 1 ? ` (${item.times} vezes)` : ''}`,
    ...(item.body ? [answerNote(item.body)] : [])]);
  return requests.size > REQUESTS_SHOWN ? [...lines, `E mais ${requests.size - REQUESTS_SHOWN} chamadas.`] : lines;
}

/**
 * The steps of a recording, in order: what the person did, what changed on the screen and the error it caused. Everything else is only counted.
 * @param {{ steps: Step[], logs: any[], from: number, to: number, platform?: string, exchanges?: Record<string, Exchange> }} input `exchanges` has what each request sent and received, by id
 */
export function buildSteps({ steps, logs, from, to, platform, exchanges = {} }) {
  const during = (/** @type {number} */ at) => at >= from && at <= to;
  const entries = entriesOf(steps.filter(step => during(step.at)).sort((a, b) => a.at - b.at), from, platform);
  const recorded = logs.filter(log => during(Date.parse(log.ts)));
  const used = addLogs(entries, recorded, exchanges);
  return {
    entries: entries.sort((a, b) => a.at - b.at).filter(tells).map(({ at, title, notes, failed, requests }) => ({ at: at - from, title, failed, notes: [...requestLines(requests), ...notes] })),
    leftOut: Math.max(0, recorded.length - used),
  };
}
