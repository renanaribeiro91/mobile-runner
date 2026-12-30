// @ts-check
// The one script the Runner injects into a page (Runtime.callFunctionOn, Chromium and WebKit alike). It must be self-contained:
// it is sent as text and runs inside the page, so nothing from this module is visible to it.
// `observe` reads the accessible tree (open shadow roots, same-origin iframes; closed shadow roots and other-origin frames become
// `opaque` nodes) and keeps each element behind an id in `window.__mr`. `prepare` and `focus` act on an element by that id.

/** @param {{ op: 'observe', scope: 'viewport' | 'all' } | { op: 'prepare', key: string } | { op: 'focus', key: string, select?: boolean } | { op: 'active' }} request */
function pageWalker(request) {
  const host = /** @type {any} */ (window);
  const registry = host.__mr || (host.__mr = { next: 1, byId: new Map(), ids: new WeakMap() });
  const TEXT_NAME_ROLES = { button: 1, link: 1, heading: 1, tab: 1, menuitem: 1, option: 1, checkbox: 1, radio: 1, switch: 1 };
  const SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, HEAD: 1, META: 1, LINK: 1, TITLE: 1 };
  const INPUT_ROLES = { button: 'button', submit: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', file: 'button' };
  const TAG_ROLES = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', IMG: 'img', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading',
    UL: 'list', OL: 'list', LI: 'listitem', NAV: 'navigation', MAIN: 'main', HEADER: 'banner', FOOTER: 'contentinfo', FORM: 'form', TABLE: 'table', DIALOG: 'dialog', SUMMARY: 'button', LABEL: 'label' };
  const MAX_VISITED = 20000;
  const TRANSITION_MS = 1000, PUT_AWAY_MS = 100;
  // Frameworks (Stencil, under Ionic) replace `childNodes` and `parentNode` on their elements to hide what they drew: only the browser's own getters tell what is really there.
  const real = (name) => /** @type {any} */ (Object.getOwnPropertyDescriptor(Node.prototype, name)).get;
  const childrenGetter = real('childNodes'), parentGetter = real('parentNode');
  const childrenOf = (node) => childrenGetter.call(node);
  let visited = 0;

  function idOf(el) {
    let id = registry.ids.get(el);
    if (!id) { id = String(registry.next++); registry.ids.set(el, id); registry.byId.set(id, new WeakRef(el)); }
    return id;
  }
  function element(key) {
    const ref = registry.byId.get(key);
    const el = ref?.deref();
    return el?.isConnected ? el : null;
  }
  function collapse(text) { return text.replace(/\s+/g, ' ').trim(); }
  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.split(' ')[0];
    if (el.isContentEditable === true && !(el.parentElement?.isContentEditable)) return 'textbox';
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      return type === 'hidden' ? 'hidden' : INPUT_ROLES[type] || 'textbox';
    }
    if (el.tagName === 'A') return el.hasAttribute('href') ? 'link' : 'generic';
    return TAG_ROLES[el.tagName] || 'generic';
  }
  function textOf(node, budget) {
    if (budget.left <= 0) return '';
    if (node.nodeType === 3) { const own = collapse(node.nodeValue || ''); budget.left -= own.length; return own; }
    if (node.nodeType !== 1 || SKIP[node.tagName]) return '';
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return '';
    const parts = [];
    let children = node.tagName === 'SLOT' ? node.assignedNodes({ flatten: true }) : childrenOf(node.shadowRoot || node);
    if (node.tagName === 'SLOT' && !children.length) children = childrenOf(node);
    for (let i = 0; i < children.length && budget.left > 0; i++) { const part = textOf(children[i], budget); if (part) parts.push(part); }
    return parts.join(' ');
  }
  // A label around its field also holds what the field shows (the options of a list, the text already written): only the label's own words are the name.
  function labelText(label) {
    const texts = label.ownerDocument.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    let words = '';
    while (texts.nextNode()) if (!texts.currentNode.parentElement.closest('select, textarea, script, style')) words += texts.currentNode.data;
    return collapse(words);
  }
  function nameOf(el, role) {
    const label = el.getAttribute('aria-label');
    if (label) return collapse(label);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const root = el.getRootNode();
      const joined = by.split(' ').map((id) => { const target = root.getElementById ? root.getElementById(id) : null; return target ? collapse(target.textContent || '') : ''; }).filter(Boolean).join(' ');
      if (joined) return joined;
    }
    const words = el.labels?.length ? labelText(el.labels[0]) : '';
    if (words) return words;
    const alt = el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder');
    if (alt) return collapse(alt);
    if (el.tagName === 'INPUT' && INPUT_ROLES[(el.getAttribute('type') || '').toLowerCase()] === 'button' && el.value) return collapse(String(el.value));
    return TEXT_NAME_ROLES[role] ? textOf(el, { left: 200 }) : '';
  }
  function scrollable(el) {
    const style = getComputedStyle(el);
    return /(auto|scroll)/.test(style.overflowY + style.overflowX) && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
  }
  function deepActive() {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
  }
  function offsetOf(win) {
    let x = 0, y = 0;
    while (win?.frameElement) { const box = win.frameElement.getBoundingClientRect(); x += box.left + win.frameElement.clientLeft; y += box.top + win.frameElement.clientTop; win = win.parent; }
    return { x: x, y: y };
  }

  function observe(scope) {
    const dpr = window.devicePixelRatio || 1;
    // A page shown larger or smaller than its layout (an iPhone zooms into a field with small letters, and shrinks a page made for a desktop): what is on the screen is the visual viewport.
    const view = window.visualViewport, zoomed = view && Math.abs(view.scale - 1) > 0.01 ? view : null;
    const zoom = zoomed ? zoomed.scale : 1, fromX = zoomed ? zoomed.offsetLeft : 0, fromY = zoomed ? zoomed.offsetTop : 0;
    const width = zoomed ? zoomed.width : window.innerWidth, height = zoomed ? zoomed.height : window.innerHeight;
    const active = deepActive();
    const px = (n) => Math.round(n * dpr * zoom);

    function walk(parent, offset, inNamed, out) {
      let list = parent.tagName === 'SLOT' ? parent.assignedNodes({ flatten: true }) : childrenOf(parent);
      if (parent.tagName === 'SLOT' && !list.length) list = childrenOf(parent);
      for (let i = 0; i < list.length; i++) emit(list[i], offset, inNamed, out);
    }
    const inside = (left, top, w, h) => left - fromX < width && top - fromY < height && left - fromX + w > 0 && top - fromY + h > 0;
    const pixels = (left, top, box) => ({ x: px(left - fromX), y: px(top - fromY), w: px(box.width), h: px(box.height) });

    function emitText(node, offset, out) {
      const text = collapse(node.nodeValue || '');
      const box = text ? node.parentElement?.getBoundingClientRect() : undefined;
      if (!box || !(box.width > 0)) return;
      const left = box.left + offset.x, top = box.top + offset.y;
      if (scope === 'all' || inside(left, top, box.width, box.height)) out.push({ key: undefined, role: 'text', name: text, rect: pixels(left, top, box), source: 'web', children: [] });
    }
    // The document of a frame the page may read; null for one of another origin.
    function frameDocument(node) {
      try { return node.contentDocument?.documentElement ? node.contentDocument : null; } catch (_e) { return null; }
    }
    function ownText(node) {
      let own = '';
      for (const child of childrenOf(node)) if (child.nodeType === 3) own += ' ' + (child.nodeValue || '');
      return collapse(own);
    }
    function shownValue(node, textbox) {
      if (!textbox) return undefined;
      return typeof node.value === 'string' ? node.value : node.isContentEditable === true ? collapse(node.textContent || '') : undefined;
    }
    function actionsOf(node, role, textbox, scrolls) {
      const tappable = (node.tagName === 'A' && node.hasAttribute('href')) || TEXT_NAME_ROLES[role] || node.tagName === 'SUMMARY' || typeof node.onclick === 'function';
      return [tappable && 'tap', textbox && 'type', scrolls && 'scroll'].filter(Boolean);
    }
    function stateOf(node, secure, scrolls) {
      const flags = { disabled: node.disabled === true || node.getAttribute('aria-disabled') === 'true', focused: node === active, checked: node.checked === true || node.getAttribute('aria-checked') === 'true',
        selected: node.getAttribute('aria-selected') === 'true', secure: secure, scrollable: scrolls };
      return Object.fromEntries(Object.entries(flags).filter((flag) => flag[1]));
    }
    function itemOf(node, role, name, box, children) {
      const tag = node.tagName.toLowerCase();
      const own = !node.shadowRoot && role === 'generic' ? ownText(node) : '';
      const secure = node.tagName === 'INPUT' && (node.getAttribute('type') || '').toLowerCase() === 'password';
      const textbox = role === 'textbox' || role === 'combobox' || role === 'slider';
      const scrolls = scrollable(node);
      const item = { key: idOf(node), role: role === 'generic' && own ? 'text' : role, name: name || own || undefined, value: secure ? undefined : shownValue(node, textbox), rect: box,
        source: 'web', state: stateOf(node, secure, scrolls), actions: actionsOf(node, role, textbox, scrolls), children: children };
      if (tag.indexOf('-') > 0 && !node.shadowRoot && !childrenOf(node).length && box.w > 0 && window.customElements.get(tag)) item.opaque = 'sombra fechada';
      return item;
    }

    function emit(node, offset, inNamed, out) {
      if (++visited > MAX_VISITED) return;
      if (node.nodeType === 3) { if (!inNamed) emitText(node, offset, out); return; }
      if (node.nodeType !== 1 || SKIP[node.tagName]) return;
      const style = getComputedStyle(node);
      if (style.display === 'none') return;
      const role = roleOf(node);
      if (role === 'hidden') return;
      const rect = node.getBoundingClientRect();
      const left = rect.left + offset.x, top = rect.top + offset.y;
      // A page drawn see-through is waiting for its turn (the next one, before it slides in): nobody sees it yet. A small see-through field stays, it is how a styled checkbox is made.
      if (scope === 'viewport' && style.opacity === '0' && rect.width * rect.height >= width * height / 2) return;
      if (scope === 'viewport' && !offset.x && !offset.y && rect.width * rect.height >= width * height / 2 && coveredWhole(node, rect, width, height)) return;
      const sized = rect.width > 0 && rect.height > 0;
      const hidden = style.visibility === 'hidden' || (scope === 'viewport' && sized && !inside(left, top, rect.width, rect.height));
      const children = [];
      const name = hidden ? '' : nameOf(node, role);
      const named = (Boolean(name) && Boolean(TEXT_NAME_ROLES[role]) && !node.getAttribute('aria-label')) || (role === 'generic' && !node.shadowRoot && node.tagName !== 'SLOT');
      if (node.tagName === 'IFRAME' || node.tagName === 'FRAME') {
        const doc = frameDocument(node);
        if (doc) emit(doc.documentElement, { x: left + node.clientLeft, y: top + node.clientTop }, false, children);
        else if (!hidden) { out.push({ key: idOf(node), role: 'frame', name: name || undefined, rect: pixels(left, top, rect), source: 'web', opaque: 'iframe de outra origem', children: [] }); return; }
      } else walk(node.shadowRoot || node, offset, named, children);
      if (hidden) { for (let c = 0; c < children.length; c++) out.push(children[c]); return; }
      out.push(itemOf(node, role, name, pixels(left, top, rect), children));
    }
    const roots = [];
    emit(document.documentElement, { x: 0, y: 0 }, false, roots);
    return { screen: { w: px(width), h: px(height), scale: dpr, orientation: width > height ? 'landscape' : 'portrait' }, nodes: roots, loading: document.readyState !== 'complete', url: location.href,
      focus: document.hasFocus(), visible: document.visibilityState !== 'hidden', editing: activeField().editable };
  }

  // A page sliding or fading in shows two pages at once: a reading waits, for a moment, for what moves over most of the screen, and for the page that left to be put away. What never ends (a spinner) or is small (a ripple) is not waited for.
  function transitions() {
    if (typeof document.getAnimations !== 'function') return [];
    return document.getAnimations().filter((animation) => {
      const effect = /** @type {any} */ (animation.effect), box = effect?.target?.getBoundingClientRect();
      return animation.playState === 'running' && Number.isFinite(effect?.getComputedTiming().endTime) && box && box.width * box.height >= window.innerWidth * window.innerHeight / 2;
    });
  }
  async function observeStill(scope, moving) {
    const end = Date.now() + TRANSITION_MS;
    for (let left = moving; left.length && Date.now() < end; left = transitions()) {
      await Promise.race([Promise.allSettled(left.map((animation) => animation.finished)), new Promise((resolve) => setTimeout(resolve, end - Date.now()))]);
      await new Promise((resolve) => setTimeout(resolve, PUT_AWAY_MS));
    }
    return observe(scope);
  }

  // Up the tree the way the screen composes it: a slotted child belongs to its slot, a shadow root to its host.
  function composedContains(outer, inner) {
    for (let node = inner; node; node = node.assignedSlot || parentGetter.call(node) || node.host) if (node === outer) return true;
    return false;
  }
  // Whether a point over `from` presses `el` because both are in its `<label>` (how lists, checkboxes and switches with a drawing of their own are made); another control on the way takes the press for itself.
  function inLabelOf(el, from) {
    for (let node = from; node; node = node.assignedSlot || parentGetter.call(node) || node.host) {
      if (node.tagName === 'LABEL') return node.control === el;
      if (/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(node.tagName)) return false;
    }
    return false;
  }
  // The label of a button that is a component is text of the host, shown inside the button by a slot: the browser answers the host for a point over it, and nothing covers the button.
  function isOwnLabel(el, hit) {
    const slotted = hit.shadowRoot ? Array.from(childrenOf(hit)).filter((child) => child.nodeType === 3 && child.assignedSlot) : [];
    return inLabelOf(el, hit) || slotted.some((child) => composedContains(el, child) || inLabelOf(el, child));
  }
  // The element really on top at a point, through every shadow root on the way down.
  function topmostAt(doc, x, y) {
    let hit = doc.elementFromPoint(x, y);
    while (hit && hit.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(x, y); if (!inner || inner === hit) break; hit = inner; }
    return hit;
  }
  function solid(el) {
    const style = getComputedStyle(el), color = /rgba?\(([^)]+)\)/.exec(style.backgroundColor), parts = color ? color[1].split(/[ ,/]+/) : [];
    return parts.length >= 3 && (parts.length < 4 || Number(parts[3]) === 1);
  }
  // Whether another page is drawn over all of this one, with a background of its own: navigation libraries keep the page that was left under the one that came. A see-through backdrop (a dialog) hides nothing.
  function coveredWhole(node, rect, width, height) {
    const hit = node.ownerDocument === document ? topmostAt(document, width / 2, height / 2) : null;
    if (!hit || composedContains(node, hit)) return false;
    const left = Math.max(rect.left, 0), top = Math.max(rect.top, 0), right = Math.min(rect.right, width), bottom = Math.min(rect.bottom, height);
    let covers = false;
    for (let over = hit; over; over = over.assignedSlot || parentGetter.call(over) || over.host) {
      if (over === node || (over.nodeType === 1 && composedContains(over, node))) return covers;
      if (over.nodeType !== 1) continue;
      if (Number(getComputedStyle(over).opacity) < 1) return false;
      const box = over.getBoundingClientRect();
      covers = covers || (solid(over) && box.left <= left && box.top <= top && box.right >= right && box.bottom >= bottom);
    }
    return covers;
  }
  function frame() {
    return new Promise((resolve) => { let done = false; const finish = () => { if (!done) { done = true; resolve(); } }; requestAnimationFrame(finish); setTimeout(finish, 50); });
  }
  async function settled(el) {
    const end = Date.now() + 500;
    let last = el.getBoundingClientRect();
    let still = 0;
    while (still < 2 && Date.now() < end) {
      await frame();
      const now = el.getBoundingClientRect();
      still = now.top === last.top && now.left === last.left && now.width === last.width && now.height === last.height ? still + 1 : 0;
      last = now;
    }
  }
  async function prepare(key) {
    const el = element(key);
    if (!el) return { error: 'STALE' };
    try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch (_e) { el.scrollIntoView({ block: 'center', inline: 'center' }); }
    await settled(el);
    // A loading or toast overlay goes away by itself, and a form just filled takes a moment to turn its button on: both are waited for before the tap is refused.
    let rect, cx, cy;
    for (const began = Date.now(), end = began + 3000; ;) {
      if (el.disabled === true || el.getAttribute('aria-disabled') === 'true') {
        if (Date.now() >= began + 1000) return { error: 'DISABLED' };
        await new Promise(resolve => setTimeout(resolve, 100));
        continue;
      }
      rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(el).visibility === 'hidden') return { error: 'HIDDEN' };
      cx = rect.left + rect.width / 2; cy = rect.top + rect.height / 2;
      const hit = topmostAt(el.ownerDocument, cx, cy);
      if (hit && (composedContains(el, hit) || isOwnLabel(el, hit))) break;
      if (Date.now() >= end) return { error: 'COVERED', by: hit ? (nameOf(hit, roleOf(hit)) || textOf(hit, { left: 60 })).slice(0, 60) : undefined };
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    const offset = offsetOf(el.ownerDocument.defaultView);
    return { x: cx + offset.x, y: cy + offset.y, rect: { x: rect.left + offset.x, y: rect.top + offset.y, w: rect.width, h: rect.height }, dpr: window.devicePixelRatio || 1,
      viewport: { w: window.innerWidth, h: window.innerHeight } };
  }
  function activeField() {
    const el = /** @type {any} */ (deepActive());
    if (!el || el.disabled === true || el.readOnly === true) return { editable: false };
    if (el.isContentEditable === true || el.tagName === 'TEXTAREA') return { editable: true };
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return { editable: el.tagName === 'INPUT' && !INPUT_ROLES[type] && type !== 'hidden' };
  }
  function focus(key, select) {
    const el = element(key);
    if (!el) return { error: 'STALE' };
    el.focus({ preventScroll: true });
    if (select) {
      if (typeof el.select === 'function') el.select();
      else if (el.isContentEditable) { const range = el.ownerDocument.createRange(); range.selectNodeContents(el); const selection = el.ownerDocument.defaultView.getSelection(); selection.removeAllRanges(); selection.addRange(range); }
    }
    return { focused: deepActive() === el || el.contains(deepActive()) };
  }

  if (request.op === 'observe') {
    const moving = transitions();
    return moving.length ? observeStill(request.scope, moving) : observe(request.scope);
  }
  if (request.op === 'prepare') return prepare(request.key);
  if (request.op === 'focus') return focus(request.key, request.select);
  if (request.op === 'active') return activeField();
  return { error: 'UNKNOWN_OP' };
}

export const walkerSource = pageWalker.toString();
