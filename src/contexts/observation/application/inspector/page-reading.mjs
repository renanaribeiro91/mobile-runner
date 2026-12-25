// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';

/** Neutral state: this page or device does not offer the reading (no debugger, no Live Reload route). */
export const unavailable = (/** @type {string} */ reason) => new RunnerError('INSPECTOR_UNAVAILABLE', { reason });
/** A failure: the page should answer and did not; trying again can work. */
export const failed = (/** @type {string} */ reason) => new RunnerError('INSPECTOR_FAILED', { reason });
/** What was asked cannot be done as asked: the reason says what to give instead. */
export const invalid = (/** @type {string} */ reason) => new RunnerError('ARGUMENT_INVALID', { reason });

const PAGE_WHY = {
  PAGE_TIMEOUT: 'O app não respondeu a tempo. Abra o app de novo no aparelho e tente outra vez.',
  CDP_DISCONNECTED: 'O app fechou a conexão com o inspetor. Abra o app de novo no aparelho.',
  MESSAGE_TOO_LARGE: 'A resposta do app passou do limite de tamanho: peça menos dados.',
};
/** What a page that did not answer says, in the person's words: a protocol code never reaches the screen. @param {unknown} error @param {string} fallback */
export const whyOf = (error, fallback) => { const message = String(/** @type {Error} */ (error)?.message ?? ''); return /** @type {Record<string, string>} */ (PAGE_WHY)[message] ?? (message.slice(0, 200) || fallback); };

/** Runs an expression in the page and returns its value: a thrown error becomes the reason. @param {import('../../infrastructure/inspector/connection/hub.mjs').PageLink} link @param {string} expression */
export async function evaluate(link, expression) {
  let answer;
  try { answer = await link.command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 5000 }); }
  catch (error) { throw failed(whyOf(error, 'A página não respondeu.')); }
  if (answer?.exceptionDetails) throw invalid(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'A página recusou o comando.').split('\n')[0].slice(0, 200));
  const { result } = answer ?? {};
  if (result?.value !== undefined) return result.value;
  if (result?.subtype === 'null') return null;
  if (!result?.objectId) return undefined;
  // The injected agent ignores returnByValue and hands back a reference: the page itself turns it into JSON.
  const text = await link.command('Runtime.callFunctionOn', { objectId: result.objectId, functionDeclaration: 'function () { return JSON.stringify(this); }', returnByValue: true }).catch(() => undefined);
  try { return typeof text?.result?.value === 'string' ? JSON.parse(text.result.value) : undefined; } catch { return undefined; }
}

/** A reading the page must answer: silence is a failure to try again, never an empty result. @param {import('../../infrastructure/inspector/connection/hub.mjs').PageLink} link @param {string} expression */
export async function read(link, expression) {
  const value = await evaluate(link, expression);
  if (value === undefined) throw failed('A página não devolveu a leitura.');
  return value;
}
