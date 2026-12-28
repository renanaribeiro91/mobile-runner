// @ts-check
import { hasWords } from '../../../../../shared/text/plain/has-words.mjs';
import { flatten } from '../../../domain/screen/tree/nodes/nodes.mjs';
import { MAX_SCROLLS } from '../../session/control/device-control.constants.mjs';

/** Scrolls until the text is there (or gone), the content ends or the limit is reached. */
export async function scrollUntil(/** @type {() => Promise<any>} */ glance, /** @type {any} */ adapter, /** @type {any} */ entry, /** @type {any} */ args) {
  const needle = args.until.text;
  const limit = Math.min(args.maxScrolls ?? 10, MAX_SCROLLS);
  const reached = (/** @type {any[]} */ nodes) => needle !== undefined && flatten(nodes).some(node => hasWords(node.name, needle) || hasWords(node.value, needle)) !== (args.until.gone === true);
  let previous = '';
  let still = 0;
  for (let turn = 0; turn < limit; turn++) {
    const seen = await glance();
    if (reached(seen.nodes)) return { motivo: 'ACHADO', rolagens: turn };
    still = seen.signature === previous ? still + 1 : 0;
    if (still >= 2) return { motivo: 'FIM_DO_CONTEUDO', rolagens: turn };
    previous = seen.signature;
    await adapter.scroll(entry, args);
  }
  return { motivo: reached((await glance()).nodes) ? 'ACHADO' : 'LIMITE', rolagens: limit };
}
