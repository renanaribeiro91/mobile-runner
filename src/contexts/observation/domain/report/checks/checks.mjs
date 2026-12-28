// @ts-check
import { safe } from '../../logs/privacy/private-text.mjs';
import { RESULT_NAMES } from './checks.constants.mjs';
// What the session proved, step by step: the first thing who reads the evidence wants to know.

/** @typedef {{ name: string, expected: string, got: string, ms?: number, proof?: string, ok?: boolean }} Row */

/**
 * The checks of a session, each once with how it ended last (one that failed and was corrected counts as it is now), and what was left out.
 * @param {Row[]} checks @param {string[]} [notVerified]
 * @returns {{ result: 'approved' | 'failed' | 'incomplete', passed: number, total: number, rows: Row[], notVerified: string[] } | null}
 */
export function checksOf(checks, notVerified = []) {
  const last = new Map(checks.map(check => [check.name, check]));
  const rows = [...last.values()], left = notVerified.filter(name => !last.has(name));
  if (!rows.length && !left.length) return null;
  const passed = rows.filter(row => row.ok).length;
  return { result: rows.some(row => row.ok === false) ? 'failed' : left.length || passed < rows.length ? 'incomplete' : 'approved', passed, total: rows.length + left.length, rows, notVerified: left };
}

/** @param {NonNullable<ReturnType<typeof checksOf>>} checks */
export const resultText = ({ result, passed, total }) => `${RESULT_NAMES[result]}: ${passed} de ${total} ${total === 1 ? 'passo conferido' : 'passos conferidos'} com sucesso`;

const cell = (/** @type {string | undefined} */ text) => safe(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ') || '—';
const seconds = (/** @type {number | undefined} */ ms) => ms === undefined ? '—' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
/** The table of the report. @param {NonNullable<ReturnType<typeof checksOf>>} checks */
export const checksTable = checks => ['| Passo | Resultado | Esperado | Obtido | Tempo | Prova |', '| --- | --- | --- | --- | --- | --- |',
  ...checks.rows.map(row => `| ${cell(row.name)} | ${row.ok ? 'Aprovado' : row.ok === false ? 'Reprovado' : 'Não conferido'} | ${cell(row.expected)} | ${cell(row.got)} | ${seconds(row.ms)} | ${row.proof ? `[print](${row.proof})` : '—'} |`),
  ...checks.notVerified.map(name => `| ${cell(name)} | Não verificado | — | — | — | — |`)];
/** The same as lines of plain text, for where a table does not show. @param {NonNullable<ReturnType<typeof checksOf>>} checks */
export const checksLines = checks => [...checks.rows.map(row => `- ${safe(row.name)}: ${row.ok ? 'aprovado' : `${row.ok === false ? 'reprovado' : 'não conferido'}. ${row.expected ? `Esperado: ${safe(row.expected)}. ` : ''}Obtido: ${safe(row.got)}`}${row.proof ? ` (${row.proof})` : ''}`),
  ...checks.notVerified.map(name => `- ${safe(name)}: não verificado`)];
