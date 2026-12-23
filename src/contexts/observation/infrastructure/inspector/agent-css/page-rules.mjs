// @ts-check
/** What the engine itself holds for each rule of the page, and whether a text still says the same. Text spliced into the page script by `agent-css.mjs`. */
export const cssPageRules = `  // The engine's own reading of a file's head (selector or condition) and body, to say whether the file still tells what the page holds for the rule.
  function probe() {
    if (probeSheet === undefined) { try { probeSheet = new window.CSSStyleSheet(); } catch (e) { probeSheet = null; } }
    return probeSheet;
  }
  function headOf(rule, kind) {
    return kind === 'style' ? rule.selectorText : conditionOf(rule);
  }
  function engineHead(text, kind) {
    var sheet = probe(), head;
    sheet.insertRule((kind === 'style' ? text : '@' + kind + ' ' + text) + ' {}', 0);
    head = headOf(sheet.cssRules[0], kind);
    sheet.deleteRule(0);
    return head;
  }
  function engineBody(text) {
    var box = document.createElement('div').style;
    box.cssText = text;
    return box.cssText;
  }
  function agrees(text, items, flat) {
    if (!probe() || items.length !== flat.length) return false;
    try {
      return items.every(function (item, at) {
        var live = flat[at];
        if (item.kind !== live.kind || item.parents.length !== live.depth) return false;
        if (engineHead(item.kind === 'style' ? text.slice(item.selFrom, item.selTo) : text.slice(item.condFrom, item.condTo), item.kind) !== headOf(live.rule, item.kind)) return false;
        return item.kind !== 'style' || engineBody(text.slice(item.bodyFrom, item.bodyTo)) === live.rule.style.cssText;
      });
    } catch (e) { return false; }
  }
  var IMPORTANT = /\\s*!\\s*important\\s*$/i;
  function outline(list, depth, into) {
    for (var at = 0, kind; at < list.length; at++) {
      kind = kindOf(list[at]);
      if (!kind) continue;
      into.push({ rule: list[at], kind: kind, depth: depth });
      if (kind !== 'style') outline(list[at].cssRules, depth + 1, into);
    }
    return into;
  }
  function outlineOf(sheet) {
    try { return outline(sheet.cssRules, 0, []); } catch (e) { return []; }
  }
  // The body and selector a rule shows: what the person last wrote (comments keep a disabled property), while the CSSOM still holds what that text applied; otherwise the CSSOM's own.
  function bodyOf(rule) {
    var kept = bodies.get(rule);
    if (kept && kept.applied === rule.style.cssText) return kept.text;
    bodies.delete(rule);
    return rule.style.cssText;
  }
  function selectorOf(rule) {
    var kept = selectors.get(rule);
    if (kept && kept.applied === rule.selectorText) return kept.text;
    selectors.delete(rule);
    return rule.selectorText;
  }
`;
