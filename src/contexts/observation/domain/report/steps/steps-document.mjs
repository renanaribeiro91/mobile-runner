// @ts-check
import { count, fence, indent } from '../markdown/markdown-blocks.mjs';
import { reportFacts } from '../session/session-report.mjs';
import { moment } from './step-by-step.mjs';

const inline = (/** @type {string} */ text) => text.replace(/\s*\n\s*/g, ' ').replace(/([<*_`])/g, '\\$1');
/** An object goes in a block of its own, inside the line it belongs to. @param {import('./step-notes.mjs').Note} line */
const noteLines = line => typeof line === 'string' ? [`- ${inline(line)}`] : [`- ${inline(line.text)}`, '', indent(fence(line.object, 'json')), ''];

/** The file saved beside the video. @param {{ session: any, project: string, video: string, entries: import('./step-by-step.mjs').Entry[], leftOut: number, lengthMs: number }} input */
export function stepsDocument({ session, project, video, entries, leftOut, lengthMs }) {
  const failures = entries.flatMap((entry, index) => entry.failed ? [index + 1] : []);
  return [
    '# Passo a passo do vídeo', '',
    ...reportFacts(session, { project }).filter(([name, value]) => value && !['Início', 'Fim', 'Estado'].includes(name)).map(([name, value]) => `- ${name}: ${value}`),
    `- Vídeo: ${video} (${moment(lengthMs)})`,
    `- Resultado: ${count(entries.length, 'passo', 'passos')}, ${failures.length ? `${count(failures.length, 'falha', 'falhas')} (${failures.length === 1 ? 'passo' : 'passos'} ${failures.join(', ')})` : 'nenhuma falha'}`, '',
    ...(entries.length ? [] : ['Nenhum toque foi registrado enquanto o vídeo gravava.', '']),
    ...entries.flatMap((entry, index) => [`**${moment(entry.at)} · ${index + 1}. ${inline(entry.title)}**${entry.failed ? ' · falhou' : ''}`, '', ...entry.notes.flatMap(noteLines), ...(entry.notes.length ? [''] : [])]),
    `Fim em ${moment(lengthMs)}.`, '',
    `${leftOut ? `Ficaram de fora ${count(leftOut, 'linha', 'linhas')} de log sem relação com os passos; o log completo está em “Salvar logs”. ` : ''}O texto digitado nos campos nunca é salvo.`, '',
  ].join('\n');
}
