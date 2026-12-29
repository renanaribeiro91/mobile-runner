// @ts-check
/**
 * The finger and the keyboard of the person inside the app's page, on an iPhone or Simulator: WebKit takes no input from outside, so the page itself plays what the person did.
 * It is installed once per page as `__runnerHand` and answers `{ ok }`, or `{ missing }` with what the page has no way to do.
 * Places come from 0 to 1 of the whole screen (`ratio` is its height over its width): a page that starts below the status bar is found by what it lacks of the screen, read with the keyboard closed.
 */
export const PAGE_HAND = String.raw`(() => {
  const SLOP = 10, BARS = 0.15, SLOWEST = 0.02, FRICTION = 0.95;
  let held = null, tallest = {}, gliding = 0;
  const parent = node => node.assignedSlot || node.parentElement || (node.getRootNode() instanceof ShadowRoot ? node.getRootNode().host : null);
  const up = (node, test) => { for (let at = node; at; at = parent(at)) if (test(at)) return at; return null; };
  const place = ({ x, y, ratio }) => {
    const width = innerWidth, whole = width * ratio, view = window.visualViewport;
    tallest[width] = Math.max(tallest[width] || 0, innerHeight);
    const bars = whole - tallest[width], top = bars > 0 && bars < whole * BARS ? bars : 0;
    return { x: x * width / (view ? view.scale : 1) + (view ? view.offsetLeft : 0), y: (y * whole - top) / (view ? view.scale : 1) + (view ? view.offsetTop : 0) };
  };
  const under = ({ x, y }) => { let found = document.elementFromPoint(x, y); while (found && found.shadowRoot) { const inner = found.shadowRoot.elementFromPoint(x, y); if (!inner || inner === found) break; found = inner; } return found; };
  const tell = (target, event) => { event.__runnerHand = true; return target.dispatchEvent(event); };
  const base = at => ({ bubbles: true, cancelable: true, composed: true, view: window, clientX: at.x, clientY: at.y, screenX: at.x, screenY: at.y });
  const pointer = (type, at, buttons) => tell(held.target, new PointerEvent(type, { ...base(at), cancelable: type !== 'pointercancel', pointerId: 1, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons, width: 20, height: 20, pressure: buttons ? 0.5 : 0 }));
  const touch = (type, at) => {
    if (typeof Touch !== 'function' || typeof TouchEvent !== 'function') return true;
    const one = new Touch({ identifier: 1, target: held.target, clientX: at.x, clientY: at.y, pageX: at.x + scrollX, pageY: at.y + scrollY, screenX: at.x, screenY: at.y, radiusX: 10, radiusY: 10, force: 1 });
    const on = type === 'touchend' || type === 'touchcancel' ? [] : [one];
    return tell(held.target, new TouchEvent(type, { bubbles: true, cancelable: type !== 'touchcancel', composed: true, view: window, touches: on, targetTouches: on, changedTouches: [one] }));
  };
  const mouse = (type, at, buttons) => tell(held.target, new MouseEvent(type, { ...base(at), button: 0, buttons, detail: 1 }));
  const scrolls = (node, axis) => {
    const root = node === document.scrollingElement, style = getComputedStyle(node), flow = axis === 'y' ? style.overflowY : style.overflowX;
    return (axis === 'y' ? node.scrollHeight > node.clientHeight + 1 : node.scrollWidth > node.clientWidth + 1) && (root ? flow !== 'hidden' : flow === 'auto' || flow === 'scroll');
  };
  const editable = node => node.isContentEditable || (/^(INPUT|TEXTAREA)$/.test(node.tagName) && !/^(button|submit|reset|checkbox|radio|range|file|color|image)$/.test(node.type || '') && !node.disabled && !node.readOnly);
  const active = () => { let node = document.activeElement; while (node && node.shadowRoot && node.shadowRoot.activeElement) node = node.shadowRoot.activeElement; return node; };
  const slide = (dx, dy) => { if (held.box) held.box.scrollBy({ left: held.axis === 'x' ? -dx : 0, top: held.axis === 'y' ? -dy : 0, behavior: 'instant' }); };
  const actions = {
    down(at, now) {
      cancelAnimationFrame(gliding);
      const target = under(at); if (!target) return false;
      held = { target, from: at, last: at, at: now, moved: false, axis: '', box: null, speed: 0, free: true };
      pointer('pointerdown', at, 1); held.free = touch('touchstart', at);
      return true;
    },
    move(at, now) {
      if (!held) return false;
      const dx = at.x - held.last.x, dy = at.y - held.last.y;
      if (!held.moved && Math.hypot(at.x - held.from.x, at.y - held.from.y) < SLOP) return true;
      if (!held.moved) {
        held.moved = true; held.axis = Math.abs(at.x - held.from.x) > Math.abs(at.y - held.from.y) ? 'x' : 'y';
        held.box = up(held.target, node => node !== document.body && node !== document.documentElement && scrolls(node, held.axis)) || (document.scrollingElement && scrolls(document.scrollingElement, held.axis) ? document.scrollingElement : null);
      }
      pointer('pointermove', at, 1);
      held.free = touch('touchmove', at) && held.free;
      const along = held.axis === 'x' ? dx : dy, spent = Math.max(1, now - held.at);
      if (held.free) { slide(dx, dy); held.speed = held.speed * 0.4 + along / spent * 0.6; }
      held.last = at; held.at = now;
      return true;
    },
    up(at, now) {
      if (!held) return false;
      if (Math.hypot(at.x - held.last.x, at.y - held.last.y) > 0) actions.move(at, now);
      pointer('pointerup', at, 0);
      const free = touch('touchend', at) && held.free, { target, moved, box, axis } = held;
      if (!moved && free) {
        mouse('mousemove', at, 0);
        const focus = mouse('mousedown', at, 1), field = up(target, node => node.nodeType === 1 && (editable(node) || node.tagName === 'SELECT')), now = active();
        if (focus && field) field.focus(); else if (focus && now && now !== document.body && !now.contains(target)) now.blur();
        mouse('mouseup', at, 0); mouse('click', at, 0);
      } else if (moved && free && box && now - held.at < 60) {
        let speed = held.speed, before = performance.now();
        const glide = time => { const spent = Math.min(32, Math.max(0, time - before)); before = time; box.scrollBy({ left: axis === 'x' ? -speed * spent : 0, top: axis === 'y' ? -speed * spent : 0, behavior: 'instant' }); speed *= Math.pow(FRICTION, spent / 16); if (Math.abs(speed) > SLOWEST) gliding = requestAnimationFrame(glide); };
        gliding = requestAnimationFrame(glide);
      }
      held = null;
      return true;
    },
    cancel(at) { if (!held) return false; pointer('pointercancel', at, 0); touch('touchcancel', at); held = null; return true; },
  };
  const key = (target, name) => { const code = { Enter: 13, Backspace: 8 }[name] || name.toUpperCase().charCodeAt(0); let free = true; for (const type of ['keydown', 'keyup']) { const event = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, composed: true, keyCode: code, which: code }); free = tell(target, event) && free; } return free; };
  const keys = {
    text(field, text) { for (const char of text) if (key(field, char)) document.execCommand('insertText', false, char); },
    delete(field) { if (key(field, 'Backspace')) document.execCommand('delete'); },
    enter(field) {
      if (!key(field, 'Enter')) return;
      if (field.tagName !== 'INPUT') { document.execCommand(field.isContentEditable ? 'insertParagraph' : 'insertLineBreak'); return; }
      field.dispatchEvent(new Event('change', { bubbles: true }));
      if (field.form && field.form.requestSubmit) { const button = field.form.querySelector('[type=submit], button:not([type])'); if (button && !button.disabled) button.click(); else if (!button) field.form.requestSubmit(); }
    },
  };
  return ({ op, text, now = performance.now(), ...at }) => {
    if (actions[op]) return { ok: actions[op](place(at), now) };
    const field = active();
    if (!field || !editable(field)) return { missing: 'field' };
    keys[op](field, text);
    return { ok: true };
  };
})()`;
