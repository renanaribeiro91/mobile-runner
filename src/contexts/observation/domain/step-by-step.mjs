// @ts-check
import { reportFacts, parseHttp, plain } from './session-report.mjs';

/**
 * One thing the person did or the phone showed while a video was recorded, `at` the moment (ms).
 * @typedef {{ at: number, action: string, name?: string, link?: boolean, on?: boolean, chosen?: boolean, place?: string, answer?: string, title?: string, alert?: string }} Step
 * @typedef {{ at: number, title: string, notes: string[], failed: boolean }} Entry
 */

/** A request belongs to the step before it for this long; what comes later was started by the app alone. */
const CAUSED_MS = 10_000;
/** The page tells a request a moment after the tap that caused it, and the clocks round. */
const SLACK_MS = 150;
/** The same thing told twice (by the app's bridge and by the phone) within this time is one. */
const SAME_MS = 3000;
const REQUESTS_SHOWN = 8;
const BODY_CHARS = 500;
const PLACES = { camera: 'a câmera', gallery: 'a galeria', browser: 'o navegador', settings: 'os ajustes', files: 'os arquivos', home: 'a tela inicial do aparelho', other: 'outro app' };
const ASSET = /\.(?:m?js|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|wasm|html?)$|^\/(?:assets|i18n|@|__|ng-cli-ws|sockjs-node|node_modules)/i;
const ANALYTICS = /(?:^|\.)(?:google-analytics\.com|analytics\.google\.com|app-measurement\.com|googletagmanager\.com|doubleclick\.net|segment\.io|mixpanel\.com|amplitude\.com|appsflyer\.com|adjust\.com|clarity\.ms|hotjar\.com|dynatrace\.com|crashlytics\.com)$/i;
/** Where the phone does not tell the moment the app closed, the Runner notices it up to this long after. */
const CLOSED_MS = 25_000;

/** A person's document or phone inside a screen text never reaches the file. */
const safe = (/** @type {string | undefined} */ text) => plain(String(text ?? '')).replace(/\d[\d.\-/ ]{5,}\d/g, '•••').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '•••').trim();
/** The answer of a request that failed, without what identifies or authenticates someone. */
const safeBody = (/** @type {string} */ text) => safe(text.replace(/("[^"]*(?:token|senha|password|secret|jwt|cpf|cnpj|e-?mail|telefone|phone|celular|nome|carteir)[^"]*"\s*:\s*)(?:"(?:\\.|[^"\\])*"|-?\d[\d.]*)/gi, '$1"•••"'));
const quoted = (/** @type {string | undefined} */ text, fallback = '') => safe(text) ? `“${safe(text)}”` : fallback;
/** Minute and second of the video. @param {number} ms */
export const moment = ms => { const seconds = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; };
const cut = (/** @type {string} */ text) => text.length > BODY_CHARS ? `${text.slice(0, BODY_CHARS)}…` : text;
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

/** The name of an event sent to an analytics service, from its address. @param {string} query */
const analyticsName = query => { try { const params = new URLSearchParams(query); return params.get('en') ?? params.get('event') ?? ''; } catch { return ''; } };

/** A step being told: what it caused joins it as the logs are read. @typedef {Entry & { requests: Map<string, any>, seen: Set<string>, step?: Step }} OpenEntry */

/** @returns {OpenEntry} */
const newEntry = (/** @type {number} */ at, /** @type {string} */ title, /** @type {Step} */ step, failed = false) => ({ at, title, notes: [], failed, requests: new Map(), seen: new Set(), step });
const note = (/** @type {OpenEntry} */ entry, /** @type {string} */ text) => { if (!entry.seen.has(text)) { entry.seen.add(text); entry.notes.push(text); } };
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
    if (step.action === 'analytics') { if (last) note(last, `Analytics: ${safe(step.name)}`); continue; }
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
function addRequest(/** @type {OpenEntry[]} */ entries, /** @type {any} */ log, /** @type {any} */ http, /** @type {{ at: number, began: number, cause?: OpenEntry, body?: string }} */ { at, began, cause, body }) {
  const bad = !/^[123]/.test(http.status), host = String(log.detail?.host ?? '').replace(/:\d+$/, '');
  if (ANALYTICS.test(host)) { const name = analyticsName(http.query); if (!cause || !name) return false; note(cause, `Analytics: ${safe(name)}`); return true; }
  if (http.method === 'OPTIONS' || ASSET.test(http.path) || (!cause && !bad)) return false;
  let owner = cause ?? entries.findLast(entry => entry.step?.action === 'alone' && entry.at <= at);
  if (!owner) { owner = newEntry(began, 'O app fez uma chamada sozinho, e ela falhou', { at: began, action: 'alone' }, true); entries.push(owner); }
  const key = `${http.method} ${http.path} ${http.status}`, same = owner.requests.get(key);
  if (same) { same.times += 1; same.ms = Number(http.ms ?? same.ms); same.body ||= body; } else owner.requests.set(key, { ...http, ms: http.ms === undefined ? undefined : Number(http.ms), times: 1, bad, body: bad ? body : undefined });
  if (bad) owner.failed = true;
  return true;
}

/** Joins the logs of the recording to the steps that caused them; answers how many had something to say. */
function addLogs(/** @type {OpenEntry[]} */ entries, /** @type {any[]} */ logs, /** @type {Record<string, string>} */ bodies) {
  let used = 0;
  for (const log of logs) {
    const at = Date.parse(log.ts);
    const http = log.channel === 'http' ? parseHttp(log.message) : null;
    const began = at - Number(http?.ms ?? 0);
    const cause = entries.findLast(entry => entry.at <= began + SLACK_MS && began - entry.at <= CAUSED_MS);
    if (http) used += Number(addRequest(entries, log, http, { at, began, cause, body: bodies[log.id] }));
    else if (log.channel === 'console' && ['error', 'fatal'].includes(log.severity) && cause && !/^Failed to load resource/i.test(log.message)) {
      note(cause, `Erro no app: ${safe(log.message.split('\n')[0]).slice(0, 200)}`); cause.failed = true; used += 1;
    }
  }
  return used;
}

/** A tap that did nothing on something without a name is not a step. */
const tells = (/** @type {OpenEntry} */ { step, requests, notes }) => step?.action !== 'tap' || step.link || safe(step.name) || requests.size || notes.length;

function requestLines(/** @type {Map<string, any>} */ requests) {
  const lines = [...requests.values()].slice(0, REQUESTS_SHOWN).flatMap(item => [
    `${item.method} ${safe(item.path)} ${item.status}${item.ms === undefined ? '' : `, ${lasted(item.ms)}`}${item.times > 1 ? ` (${item.times} vezes)` : ''}`,
    ...(item.body ? [`Resposta: ${cut(safeBody(item.body))}`] : [])]);
  return requests.size > REQUESTS_SHOWN ? [...lines, `E mais ${requests.size - REQUESTS_SHOWN} chamadas.`] : lines;
}

/**
 * The steps of a recording, in order: what the person did, what changed on the screen and the error it caused. Everything else is only counted.
 * @param {{ steps: Step[], logs: any[], from: number, to: number, platform?: string, bodies?: Record<string, string> }} input `bodies` has the answer of each request that failed, by id
 */
export function buildSteps({ steps, logs, from, to, platform, bodies = {} }) {
  const during = (/** @type {number} */ at) => at >= from && at <= to;
  const entries = entriesOf(steps.filter(step => during(step.at)).sort((a, b) => a.at - b.at), from, platform);
  const recorded = logs.filter(log => during(Date.parse(log.ts)));
  const used = addLogs(entries, recorded, bodies);
  return {
    entries: entries.sort((a, b) => a.at - b.at).filter(tells).map(({ at, title, notes, failed, requests }) => ({ at: at - from, title, failed, notes: [...requestLines(requests), ...notes] })),
    leftOut: Math.max(0, recorded.length - used),
  };
}

/** The file saved beside the video. @param {{ session: any, project: string, video: string, entries: { at: number, title: string, notes: string[], failed: boolean }[], leftOut: number, lengthMs: number }} input */
export function stepsDocument({ session, project, video, entries, leftOut, lengthMs }) {
  const failures = entries.flatMap((entry, index) => entry.failed ? [index + 1] : []);
  const many = (/** @type {number} */ total, /** @type {string} */ one, /** @type {string} */ more) => `${total} ${total === 1 ? one : more}`;
  const inline = (/** @type {string} */ text) => text.replace(/\s*\n\s*/g, ' ').replace(/([<*_`])/g, '\\$1');
  return [
    '# Passo a passo do vídeo', '',
    ...reportFacts(session, { project }).filter(([name, value]) => value && !['Início', 'Fim', 'Estado'].includes(name)).map(([name, value]) => `- ${name}: ${value}`),
    `- Vídeo: ${video} (${moment(lengthMs)})`,
    `- Resultado: ${many(entries.length, 'passo', 'passos')}, ${failures.length ? `${many(failures.length, 'falha', 'falhas')} (${failures.length === 1 ? 'passo' : 'passos'} ${failures.join(', ')})` : 'nenhuma falha'}`, '',
    ...(entries.length ? [] : ['Nenhum toque foi registrado enquanto o vídeo gravava.', '']),
    ...entries.flatMap((entry, index) => [`**${moment(entry.at)} · ${index + 1}. ${inline(entry.title)}**${entry.failed ? ' · falhou' : ''}`, '', ...entry.notes.map(text => `- ${inline(text)}`), ...(entry.notes.length ? [''] : [])]),
    `Fim em ${moment(lengthMs)}.`, '',
    `${leftOut ? `Ficaram de fora ${many(leftOut, 'linha', 'linhas')} de log sem relação com os passos; o log completo está em “Salvar logs”. ` : ''}O texto digitado nos campos nunca é salvo.`, '',
  ].join('\n');
}
