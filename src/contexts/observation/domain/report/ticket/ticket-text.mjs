// @ts-check
import { safe } from '../../logs/privacy/private-text.mjs';
import { checksLines, resultText } from '../checks/checks.mjs';
import { clock, parseHttp } from '../session/report-values.mjs';
import { failuresOf } from '../session/session-report.mjs';
import { LINES_SHOWN, LINE_CHARS, INTERNAL } from './ticket-text.constants.mjs';
// The text of a ticket: short, ready to paste, and with nothing that identifies someone. The details stay in the files beside it.

/** Which files of the evidence folder go to a ticket and which stay in the team. @param {string[]} files */
export const splitFiles = files => ({ attach: files.filter(name => !INTERNAL.test(name) && name !== 'ticket.md'), internal: files.filter(name => INTERNAL.test(name)) });

const short = (/** @type {string} */ text) => { const line = safe(text.split('\n').find(part => part.trim()) ?? ''); return line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line; };
/** Same thing told many times is one line with the count. @param {{ ts: string, text: string }[]} lines */
function grouped(lines) {
  /** @type {Map<string, { ts: string, times: number }>} */
  const seen = new Map();
  for (const { ts, text } of lines) { const known = seen.get(text); if (known) known.times += 1; else seen.set(text, { ts, times: 1 }); }
  const shown = [...seen].slice(0, LINES_SHOWN).map(([text, { ts, times }]) => `- ${clock(ts)} · ${text}${times > 1 ? ` (${times} vezes)` : ''}`);
  return seen.size > LINES_SHOWN ? [...shown, `- e mais ${seen.size - LINES_SHOWN}, no resumo.md`] : shown;
}
/** The address without its query, where codes and documents travel. @param {any} log */
function requestLine({ ts, message, detail }) {
  const http = parseHttp(message);
  return { ts, text: http ? `${http.method} ${safe(`${detail?.host ?? ''}${http.path}`)}: ${/^\d/.test(http.status) ? `resposta ${http.status}` : http.status}` : short(message) };
}

/** @param {{ title: string, facts: [string, string][], events: any[], notes?: string, checks?: ReturnType<typeof import('../checks/checks.mjs').checksOf>, attach: string[] }} input */
export function ticketText({ title, facts, events, notes, checks, attach }) {
  const { errors, requests } = failuresOf(events);
  const found = [...(errors.length ? ['Erros:', ...grouped(errors.map(log => ({ ts: log.ts, text: short(log.message ?? '') })))] : []),
    ...(requests.length ? ['Chamadas que falharam:', ...grouped(requests.map(requestLine))] : [])];
  return [title, '', ...(checks ? [resultText(checks), ...checksLines(checks), ''] : []), 'Onde foi testado',
    ...facts.filter(([name, value]) => value && name !== 'Estado').map(([name, value]) => `- ${name}: ${value}`), '',
    ...(notes ? ['O que foi feito', notes, ''] : []),
    'O que o Runner registrou', ...(found.length ? found : ['Nenhum erro e nenhuma chamada com falha durante a sessão.']), '',
    'Anexos', ...attach.map(name => `- ${name}`), ''].join('\n');
}
