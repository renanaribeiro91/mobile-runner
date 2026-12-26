// @ts-check
import { safe } from '../../logs/privacy/private-text.mjs';
import { eventOf } from '../analytics/analytics-events.mjs';
import { analyticsNote } from './step-notes.mjs';
import { SAME_MS, PLACES, CLOSED_MS } from './step-by-step.constants.mjs';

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
export const newEntry = (/** @type {number} */ at, /** @type {string} */ title, /** @type {Step} */ step, failed = false) => ({ at, title, notes: [], failed, requests: new Map(), seen: new Set(), step });
export const note = (/** @type {OpenEntry} */ entry, /** @type {Note} */ line) => { const key = typeof line === 'string' ? line : line.text + line.object; if (!entry.seen.has(key)) { entry.seen.add(key); entry.notes.push(line); } };
export const noteAnalytics = (/** @type {OpenEntry} */ entry, /** @type {import('../analytics/analytics-events.mjs').AnalyticsEvent} */ event, logged = true) => note(entry, analyticsNote(event, logged));
const retitle = (/** @type {OpenEntry} */ entry, /** @type {Step} */ step) => { entry.step = step; entry.title = /** @type {string} */ (titleOf(step)); };

/** What the person did, one entry each; what the screen showed after it is a note of the same entry. @param {Step[]} steps @param {number} from @param {string} [platform] */
export function entriesOf(steps, from, platform) {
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
