// @ts-check
import { metricsFromPage, pagePerformanceExpression } from '../../../infrastructure/inspector/performance/page-performance.mjs';
import { evaluate, failed, read, whyOf } from './page-reading.mjs';

/** @param {{ linkOf: (sessionId: string) => Promise<{ link: import('../../../infrastructure/inspector/connection/hub.mjs').PageLink, via: 'web' | 'cdp' | 'agent' }>, now: () => number }} deps */
export function createPagePerformance({ linkOf, now }) {
  /** How the page is doing now, with the same fields in every mode: the protocol's own metrics where it has them (browser, Android), always completed by what the page itself reports; what no engine exposes stays out. `gc` collects garbage first so the memory is what the page really holds (the agent has no collector). @param {{ sessionId: string, gc?: boolean }} request */
  async function performance({ sessionId, gc = false }) {
    const { link, via } = await linkOf(sessionId);
    const collects = via !== 'agent';
    /** @type {Record<string, number>} */
    let by = {};
    try {
      if (collects) {
        await link.command('Performance.enable', {});
        if (gc) await link.command('HeapProfiler.collectGarbage', {}).catch(() => {});
        const { metrics } = await link.command('Performance.getMetrics', {});
        by = Object.fromEntries((metrics ?? []).map((/** @type {{ name: string, value: number }} */ item) => [item.name, item.value]));
      }
    } catch (error) {
      throw failed(whyOf(error, 'A página não respondeu às métricas.'));
    }
    // With a protocol the page's own reading only completes the answer; without one it is the answer.
    const page = metricsFromPage(await (collects ? evaluate(link, pagePerformanceExpression).catch(() => undefined) : read(link, pagePerformanceExpression)));
    return { at: new Date(now()).toISOString(), collected: collects && gc, canCollect: collects, heapUsedBytes: by.JSHeapUsedSize ?? page.heapUsedBytes, heapTotalBytes: by.JSHeapTotalSize ?? page.heapTotalBytes, domNodes: by.Nodes ?? page.domNodes, documents: by.Documents ?? page.documents,
      eventListeners: by.JSEventListeners, layouts: by.LayoutCount, styleRecalcs: by.RecalcStyleCount, layoutSeconds: by.LayoutDuration, scriptSeconds: by.ScriptDuration, taskSeconds: by.TaskDuration,
      loadSeconds: page.loadSeconds, firstPaintSeconds: page.firstPaintSeconds, resources: page.resources, fps: page.fps };
  }

  return { performance };
}
