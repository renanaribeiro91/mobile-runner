// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { hasWords } from '../../../../../shared/text/plain/has-words.mjs';
import { plainText } from '../../../../../shared/text/plain/plain-text.mjs';
import { assignRefs } from '../../../domain/screen/tree/nodes/refs.mjs';
import { compactText } from '../../../domain/screen/tree/nodes/text.mjs';
import { flatten } from '../../../domain/screen/tree/nodes/nodes.mjs';
import { pruneTree } from '../../../domain/screen/tree/pruning/prune.mjs';
import { closestTo, screenDiff, screenHead } from '../../../domain/screen/facts/screen-facts.mjs';
import { DIALOG_STILL_MS, FIRST_LOOK_MS, LONGEST_WAIT_MS, LOST_READINGS, TIMEOUT_NODES, WAIT_MS, WORKING_MS } from '../control/device-control.constants.mjs';

const selects = (/** @type {any} */ want) => Boolean(want.text || want.ref || want.role || want.name);
const asked = (/** @type {any} */ want) => want.text ?? want.name ?? want.role ?? want.ref;
const labelOf = (/** @type {any} */ node) => `${node.role}${node.name ? ` "${node.name}"` : ''}`;

/** A dialog with something to touch waits for the person; one with nothing ("Carregando") leaves by itself. */
const asksAnswer = (/** @type {any[]} */ nodes) => flatten(nodes).some(node => node.role === 'dialog' && flatten(node.children ?? []).some(child => child.role === 'button' && child.actions?.includes('tap') && !child.state?.disabled));

/** A dialog with nothing to touch in it is the app saying it is working ("Processando"). */
const working = (/** @type {any} */ node) => node.role === 'dialog' && !flatten(node.children ?? []).some(child => child.actions?.length);

/** Whether what was asked can be waited for. @param {any} want */
export const waitable = want => want.any ? want.any.length > 0 && want.any.every(selects) : selects(want) || want.url !== undefined || Boolean(want.idle);

/**
 * Looks at the screen until it is as asked, the time ends or the control keeps failing. `any` is a list of alternatives: the first one there answers, and is told with its place in the list.
 * What was not found comes with what is on the screen instead: title, open dialog, the closest name and the elements with refs, so nothing has to be read again.
 * @param {{ glance: () => Promise<any>, unread: (seen: any) => string | undefined, table: any, url?: () => Promise<any>, now: () => number, sleep: (ms: number) => Promise<void> }} deps
 */
export function createScreenWait({ glance, unread, table, url, now, sleep }) {
  /** @param {any} want @param {{ timeoutMs?: number, usualMs?: number, intervalMs?: number, entry?: any, seen?: any, clear?: (seen: any, wanted: (string | undefined)[]) => Promise<any> }} [options] `entry` is what `want.ref` points to; `seen` is a reading just made, looked at first; `clear` closes what is known to get in the way and answers the screen after it. @returns {Promise<any>} */
  return async function wait(want, { timeoutMs, usualMs = WAIT_MS, intervalMs = 500, entry, seen: given, clear } = {}) {
    if (!waitable(want)) throw new RunnerError('ARGUMENT_INVALID');
    const began = now(), longest = began + LONGEST_WAIT_MS;
    let limit = Math.min(began + (timeoutMs ?? usualMs), longest);
    /** Nobody said how long, and the app shows it is still working: the answer is on its way. */
    const goesOn = (/** @type {any} */ seen) => {
      if (timeoutMs !== undefined || now() >= longest || !flatten(seen?.nodes ?? []).some(working)) return false;
      limit = Math.min(now() + WORKING_MS, longest);
      return true;
    };
    const choices = want.any ?? [want];
    const find = (/** @type {any} */ choice, /** @type {any[]} */ nodes) => flatten(nodes).find(node => (!choice.text || hasWords(`${node.name ?? ''}\n${node.value ?? ''}`, choice.text)) && (!choice.role || node.role === choice.role && (want.gone || choice.text || choice.name || !working(node))) &&
      (!choice.name || hasWords(node.name ?? '', choice.name)) && (!choice.ref || !entry || (entry.key !== undefined ? node.key === entry.key : node.role === entry.role && node.name === entry.name)));
    /** @type {any} */ let last;
    /** @type {any} */ let before;
    /** @type {string | undefined} */ let previousLook;
    /** @type {string | undefined} */ let unseen;
    let pause = 0, failures = 0, stillSince = now();
    const late = Symbol('late');
    const timedOut = (motivo = 'TIMEOUT') => {
      const nodes = last ? assignRefs(table, last.nodes, { count: false }) : [];
      const near = !want.gone && choices.map((/** @type {any} */ choice) => choice.text ?? choice.name).filter(Boolean).map((/** @type {string} */ text) => closestTo(nodes, text)).find(Boolean);
      const moving = want.idle && before && last ? screenDiff(before.nodes, last.nodes) : {};
      return { ok: false, motivo, ...screenHead(nodes), ...(near ? { parecido: `[${near.ref}] ${labelOf(near)}` } : {}),
        ...(want.idle && last ? { mexendo: last.loading ? ['a página ainda carrega'] : [...(moving.entrou ?? []), ...(moving.saiu ?? [])] } : {}),
        resumo: compactText(pruneTree(nodes, { maxNodes: TIMEOUT_NODES }).nodes, '').trim(), ...(unseen ? { naoLido: unseen } : {}) };
    };
    /** @type {any} */ let cleared;
    for (let ready = given; ; ready = cleared, cleared = undefined) {
      // The deadline holds even when one reading is slow: the wait answers on time and the queue moves on.
      /** @type {any} */ let timer;
      const seen = ready ?? await Promise.race([glance().catch(error => ({ error })), new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, limit - now()), late); })]).finally(() => clearTimeout(timer));
      if (seen === late) { if (goesOn(last)) continue; return timedOut(); }
      // One lost reading is not the answer: it is read again, and only a control that keeps failing is told.
      if (seen.error) {
        if (++failures >= LOST_READINGS || now() >= limit) throw seen.error;
        await sleep(Math.min(intervalMs, Math.max(0, limit - now())));
        continue;
      }
      failures = 0;
      unseen = want.gone ? unread(seen) : undefined;
      const hit = choices.filter(selects).map((/** @type {any} */ choice) => ({ choice, node: find(choice, seen.nodes) })).find((/** @type {any} */ item) => item.node);
      const matched = !choices.some(selects) || (want.gone ? !hit && !unseen : Boolean(hit));
      const there = want.url === undefined || (url !== undefined && plainText(await url()).includes(plainText(want.url)));
      if (matched && there && (!want.idle || (seen.signature === last?.signature && !seen.loading))) {
        const { dialogo } = screenHead(seen.nodes);
        return { ok: true, ...(hit && !want.gone ? { achado: labelOf(hit.node), ...(want.any ? { qual: asked(hit.choice), indice: choices.indexOf(hit.choice) } : {}) } : {}), ...(dialogo ? { dialogo } : {}) };
      }
      const free = clear ? await clear(seen, choices.flatMap((/** @type {any} */ choice) => [choice.text, choice.name])) : seen;
      if (free !== seen && now() < limit) { cleared = free; continue; }
      before = last;
      last = seen;
      if (now() >= limit && !goesOn(seen)) return timedOut();
      // Looks again soon and slows down while nothing changes; a still screen is judged at the asked pace, or a pause in an animation would pass for it.
      const changed = seen.signature !== previousLook;
      if (changed) stillSince = now();
      else if (!want.gone && !want.idle && !seen.loading && now() - stillSince >= DIALOG_STILL_MS && asksAnswer(seen.nodes)) return timedOut('DIALOG_OPEN');
      previousLook = seen.signature;
      pause = want.idle ? intervalMs : changed ? Math.min(FIRST_LOOK_MS, intervalMs) : Math.min(pause * 2, intervalMs);
      await sleep(Math.min(pause, Math.max(0, limit - now())));
    }
  };
}
