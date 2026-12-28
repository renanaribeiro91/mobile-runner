// @ts-check
import { APP_FAILURES } from './flow-check.constants.mjs';

const wanted = (/** @type {any} */ choice) => choice.text ?? choice.name ?? choice.role;
/** What a step says must be on the screen after it, or undefined when it says nothing. In a list of alternatives the first is the expected one. @param {any} step @returns {string | undefined} */
export const expectedOf = ({ expect, wait }) => expect ?? (wait?.any ? wanted(wait.any[0]) : wait && (wanted(wait) ?? wait.url) ? `${wanted(wait) ?? wait.url}${wait.gone ? ' some da tela' : ''}` : undefined);

/**
 * A set of steps told as one line of the report: what was expected and what came, in the person's words. `ok` stays undefined when nothing was judged: no step said what to
 * expect, or it stopped for a reason that is not the app's (the time of the set, a lost device, the control turned off).
 * @param {any} done what `runFlow` answered @param {{ failedRequests?: number }} [seen]
 * @returns {{ ok?: boolean, expected: string, got: string }}
 */
export function flowCheck(done, { failedRequests = 0 } = {}) {
  const expected = done.esperava.join(' · ');
  const calls = failedRequests ? `; ${failedRequests} ${failedRequests === 1 ? 'chamada falhou' : 'chamadas falharam'}` : '';
  if (done.ok) return { ...(expected ? { ok: true } : {}), expected, got: `${expected ? 'Igual ao esperado' : 'Passos feitos, sem nada a conferir'}${calls}` };
  const { passo, motivo, apareceu } = done.parou, last = done.passos.at(-1) ?? {}, dialog = last.dialogo;
  if (!APP_FAILURES.has(motivo)) return { expected, got: `Parou no passo ${passo} sem poder conferir (${motivo})${calls}` };
  const what = apareceu ? `apareceu "${apareceu}"` : motivo === 'NOT_FOUND' ? 'o elemento não está na tela' : `não apareceu "${last.esperava ?? 'o esperado'}"`;
  return { ok: false, expected, got: `Passo ${passo}: ${what}${dialog && dialog !== apareceu ? `; ficou aberto "${dialog}"` : ''}${calls}` };
}
