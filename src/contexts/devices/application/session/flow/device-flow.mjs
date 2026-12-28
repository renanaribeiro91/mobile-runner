// @ts-check
import { expectedOf } from './flow-check.mjs';
import { FLOW_MS, FLOW_NODES } from '../control/device-control.constants.mjs';

const failureOf = (/** @type {any} */ done) => done.ask ?? (done.esperado === false ? 'EXPECT_NOT_MET' : done.motivo ?? 'STEP_FAILED');

/**
 * Several steps in one call: each acts (as `send`) or waits (`{ wait: { … } }`), one after the other, and the first that does not work ends it. The answer is what each step did and took,
 * where and why it stopped, and the screen as it is now, so the caller neither asks step by step nor reads the screen again. It has no way to change or erase the device's data: that is `operate`, with the person's yes.
 * @param {{ send: (op: string, args: any) => Promise<any>, wait: (args: any) => Promise<any>, observe: (options: any) => Promise<any> }} control @param {any[]} steps @param {{ now?: () => number, budgetMs?: number }} [options]
 */
export async function runFlow(control, steps, { now = Date.now, budgetMs = FLOW_MS } = {}) {
  const started = now(), passos = [];
  /** @type {any} */ let stopped;
  for (const [index, { action, wait, timeoutMs, ...args }] of steps.entries()) {
    const began = now();
    if (began - started >= budgetMs) { stopped = { passo: index + 1, motivo: 'FLOW_TIME_OVER' }; break; }
    /** @type {any} */ let done;
    try { done = wait ? await control.wait({ for: wait, ...(timeoutMs ? { timeoutMs } : {}) }) : await control.send(action, { ...args, ...(timeoutMs ? { timeoutMs } : {}) }); }
    catch (error) { done = { ok: false, motivo: /** @type {any} */ (error)?.code ?? 'STEP_FAILED' }; }
    const { resumo, obs, tela, ...facts } = done;
    const esperava = expectedOf({ expect: args.expect, wait });
    passos.push({ passo: index + 1, ...(esperava ? { esperava } : {}), ms: Math.max(0, Math.round(now() - began)), ...facts, ...(done.ok && !wait ? { resumo } : wait && done.ok ? { resumo: `Esperou ${done.achado ?? 'a tela'}` } : {}) });
    // Another ending came than the first one of the list: the next steps were meant for a screen that is not there.
    if (done.ok && wait?.any && done.indice) { stopped = { passo: index + 1, motivo: 'OTHER_ENDING', apareceu: done.qual }; break; }
    if (!done.ok || done.esperado === false) { stopped = { passo: index + 1, motivo: failureOf(done), ...(done.options?.length ? { options: done.options } : {}), ...(done.parecido ? { parecido: done.parecido } : {}) }; break; }
  }
  const seen = await control.observe({ maxNodes: FLOW_NODES }).catch(() => undefined);
  return { ok: !stopped, esperava: [...new Set(steps.map(expectedOf).filter(Boolean))], passos, ...(stopped ? { parou: stopped, faltaram: steps.length - passos.length } : {}), ms: Math.max(0, Math.round(now() - started)), ...(seen?.titulo ? { titulo: seen.titulo } : {}), tela: seen?.text ?? '' };
}
