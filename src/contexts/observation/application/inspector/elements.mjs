// @ts-check
import { componentProbe } from '../../infrastructure/inspector/elements/component-probe.mjs';
import { invalid, read } from './page-reading.mjs';

const DEFAULT_PROPS = ['display', 'color', 'background-color', 'font-size', 'font-family', 'font-weight', 'width', 'height', 'margin', 'padding', 'position'];

/** @param {{ linkOf: (sessionId: string) => Promise<{ link: import('../../infrastructure/inspector/connection/hub.mjs').PageLink, via: 'web' | 'cdp' | 'agent' }> }} deps */
export function createElementQuery({ linkOf }) {
  /** Elements that match, with the computed value of the properties asked for. @param {{ sessionId: string, selector: string, properties?: string[], limit?: number, component?: boolean }} request */
  async function dom({ sessionId, selector, properties = DEFAULT_PROPS, limit = 5, component = false }) {
    if (typeof selector !== 'string' || !selector.length || selector.length > 500) throw invalid('Diga um seletor CSS.');
    if (!properties.every(name => /^-{0,2}[a-z][a-z0-9-]{1,60}$/.test(name)) || properties.length > 40) throw invalid('Propriedades CSS inválidas (até 40).');
    const { link } = await linkOf(sessionId);
    return read(link, `(function (selector, props, limit, withComponent) {
      var list = Array.prototype.slice.call(document.querySelectorAll(selector));
      var componentOf = ${componentProbe};
      return { total: list.length, items: list.slice(0, limit).map(function (el) {
        var style = getComputedStyle(el), box = el.getBoundingClientRect(), computed = {};
        props.forEach(function (name) { computed[name] = style.getPropertyValue(name); });
        return { tag: el.tagName.toLowerCase(), id: el.id || undefined, classes: Array.prototype.slice.call(el.classList), text: (el.textContent || '').trim().slice(0, 200),
          rect: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }, computed: computed, component: withComponent ? componentOf(el) : undefined };
      }) };
    })(${JSON.stringify(selector)}, ${JSON.stringify(properties)}, ${Math.min(Math.max(1, Math.trunc(limit)), 50)}, ${component === true})`);
  }

  return { dom };
}
