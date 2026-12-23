// @ts-check
/** A rule as DevTools expects it: ranges, properties, selectors and the groups that hold it. Text spliced into the page script by `agent-css.mjs`. */
export const cssRuleAnswer = `  function where(view, offset) {
    var low = 0, high = view.starts.length - 1, mid;
    while (low < high) { mid = (low + high + 1) >> 1; if (view.starts[mid] <= offset) low = mid; else high = mid - 1; }
    return { line: low, column: offset - view.starts[low] };
  }
  function rangeOf(view, from, to) {
    var start = where(view, from), end = where(view, to);
    return { startLine: start.line, startColumn: start.column, endLine: end.line, endColumn: end.column };
  }
  function offsetOf(view, line, column) {
    return Math.min((view.starts[line] === undefined ? view.text.length : view.starts[line]) + column, view.text.length);
  }
  function itemOf(view, rule) {
    for (var at = 0; at < view.items.length; at++) if (view.items[at].rule === rule) return view.items[at];
  }
  function longhandsOf(found) {
    var box = document.createElement('div').style, list = [];
    box.setProperty(found.name, found.value.replace(IMPORTANT, ''));
    for (var at = 0; at < box.length; at++) list.push({ name: box[at], value: box.getPropertyValue(box[at]) });
    return list;
  }
  function styleOf(view, item) {
    var rule = item.rule, body = view.text.slice(item.bodyFrom, item.bodyTo), listed = {}, shorthands = [];
    for (var at = 0; at < rule.style.length; at++) listed[rule.style[at]] = true;
    var properties = declarations(body).map(function (found) {
      var important = IMPORTANT.test(found.value), property, longhands;
      property = { name: found.name, value: found.value.replace(IMPORTANT, ''), important: important, text: body.slice(found.from, found.to), disabled: found.disabled, implicit: false, parsedOk: true,
        range: rangeOf(view, item.bodyFrom + found.from, item.bodyFrom + found.to) };
      if (!found.disabled && !listed[found.name]) {
        longhands = longhandsOf(found);
        if (longhands.length) { property.longhandProperties = longhands; shorthands.push({ name: found.name, value: property.value, important: important }); }
      }
      return property;
    });
    return { styleSheetId: rule.parentStyleSheet.styleSheetId, cssText: body, range: rangeOf(view, item.bodyFrom, item.bodyTo), shorthandEntries: shorthands, cssProperties: properties };
  }
  function selectorListOf(view, item) {
    var text = view.text, list = [], from = item.selFrom, at = from, depth = 0, next;
    function push(end) {
      var start = from, stop = end;
      while (start < stop && /\\s/.test(text[start])) start++;
      while (stop > start && /\\s/.test(text[stop - 1])) stop--;
      list.push({ text: text.slice(start, stop), range: rangeOf(view, start, stop) });
    }
    while (at < item.selTo) {
      next = skip(text, at);
      if (next !== at) { at = next; continue; }
      if (text[at] === '(' || text[at] === '[') depth++;
      else if (text[at] === ')' || text[at] === ']') depth--;
      else if (text[at] === ',' && !depth) { push(at); from = at + 1; }
      at++;
    }
    push(item.selTo);
    return { selectors: list, text: text.slice(item.selFrom, item.selTo), range: rangeOf(view, item.selFrom, item.selTo) };
  }
  function supportsNow(condition) {
    try { return window.CSS.supports(condition); } catch (e) { return true; }
  }
  function ruleOf(view, item) {
    var sheet = item.rule.parentStyleSheet, rule = { styleSheetId: sheet.styleSheetId, selectorList: selectorListOf(view, item), origin: sheet === inspectorSheet ? 'inspector' : 'regular', style: styleOf(view, item), ruleTypes: [] };
    item.parents.slice().reverse().forEach(function (group) {
      var entry = { text: view.text.slice(group.condFrom, group.condTo), range: rangeOf(view, group.condFrom, group.condTo), styleSheetId: sheet.styleSheetId };
      if (group.kind === 'media') { entry.source = 'mediaRule'; rule.ruleTypes.push('MediaRule'); (rule.media = rule.media || []).push(entry); }
      else if (group.kind === 'supports') { entry.active = supportsNow(entry.text); rule.ruleTypes.push('SupportsRule'); (rule.supports = rule.supports || []).push(entry); }
    });
    return rule;
  }
`;
