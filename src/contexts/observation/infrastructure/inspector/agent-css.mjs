// @ts-check
/**
 * What the injected agent adds to chobitsu's CSS domain so the Styles pane edits a stylesheet rule as it does in Chrome. chobitsu answers a rule without a source range, never
 * lists a rule inside @media or @supports, and writes only `style=""` edits, which DevTools treats as read-only. Each sheet has one text the pane works on: the file itself when
 * it can be read and its rules line up with the page's CSSOM (so the line numbers are the file's), otherwise one line of `selector {body}` per rule rebuilt from the CSSOM.
 * Ranges, media/supports arrays, selector edits, new rules in the inspector stylesheet and implicit longhands answer as Chrome's CDP does. The text is a function over
 * `window.chobitsu`, spliced into the page script, so it holds no backtick and no template placeholder.
 */
export const agentCss = `(function (chobitsu) {
  var css = chobitsu.domain && chobitsu.domain('CSS');
  if (!css || css.__runnerCss) return;
  css.__runnerCss = true;
  var bodies = new WeakMap(), selectors = new WeakMap(), sources = new WeakMap(), shown = new WeakMap(), inspectorSheet, probeSheet, queue = Promise.resolve();
  var original = { matched: css.getMatchedStylesForNode, text: css.getStyleSheetText, edit: css.setStyleTexts };
  var GROUPS = [['CSSMediaRule', 'media'], ['CSSSupportsRule', 'supports'], ['CSSLayerBlockRule', 'layer'], ['CSSContainerRule', 'container']];
  function sheetOf(id) {
    for (var at = 0; at < document.styleSheets.length; at++) if (document.styleSheets[at].styleSheetId === id) return document.styleSheets[at];
  }
  function kindOf(rule) {
    if (rule instanceof window.CSSStyleRule) return 'style';
    for (var at = 0; at < GROUPS.length; at++) if (window[GROUPS[at][0]] && rule instanceof window[GROUPS[at][0]]) return GROUPS[at][1];
  }
  function conditionOf(rule) {
    return rule.media ? rule.media.mediaText : rule.conditionText !== undefined ? (rule.containerName ? rule.containerName + ' ' : '') + rule.conditionText : rule.name || '';
  }
  // Edits one at a time: each reads the sheet as the one before left it.
  function serial(task) {
    var run = queue.then(task);
    queue = run.then(function () {}, function () {});
    return run;
  }
  // The engine's own reading of a file's head (selector or condition) and body, to say whether the file still tells what the page holds for the rule.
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
  function skip(text, at) {
    var end;
    if (text[at] === '/' && text[at + 1] === '*') { end = text.indexOf('*/', at + 2); return end < 0 ? text.length : end + 2; }
    if (text[at] === '"' || text[at] === "'") { for (end = at + 1; end < text.length && text[end] !== text[at]; end++) if (text[end] === '\\\\') end++; return end + 1; }
    return at;
  }
  function declarations(body) {
    var found = [], at = 0, from, depth, quote, end, text, comment, match;
    while (at < body.length) {
      if (/\\s/.test(body[at])) { at++; continue; }
      from = at;
      if (body.slice(at, at + 2) === '/*') {
        end = body.indexOf('*/', at + 2); end = end < 0 ? body.length : end + 2; comment = body.slice(at + 2, end - 2); at = end;
        match = /^\\s*([-\\w]+)\\s*:\\s*([^]*?)\\s*;?\\s*$/.exec(comment);
        if (match) found.push({ name: match[1], value: match[2], from: from, to: at, disabled: true });
        continue;
      }
      depth = 0; quote = '';
      while (at < body.length && !(body[at] === ';' && !depth && !quote)) {
        if (quote) { if (body[at] === '\\\\') at++; else if (body[at] === quote) quote = ''; }
        else if (body[at] === '"' || body[at] === "'") quote = body[at];
        else if (body[at] === '(') depth++;
        else if (body[at] === ')') depth--;
        at++;
      }
      if (at < body.length) at++;
      text = body.slice(from, at);
      match = /^([-\\w]+)\\s*:\\s*([^]*?)\\s*;?$/.exec(text);
      if (match) found.push({ name: match[1], value: match[2], from: from, to: at, disabled: false });
    }
    return found;
  }
  function closeOf(text, at) {
    var depth = 0, next;
    while (at < text.length) {
      next = skip(text, at);
      if (next !== at) { at = next; continue; }
      if (text[at] === '{') depth++;
      else if (text[at] === '}' && !--depth) return at;
      at++;
    }
    return -1;
  }
  // The rules of a sheet's file in the CSSOM's order (rules and the groups that hold them), or null when the file has a shape the CSSOM would not give (nested rules, stray braces).
  function parse(text) {
    var items = [];
    function walk(from, to, parents) {
      var at = from, next, start, end, close, head, kind, item;
      while (at < to) {
        next = skip(text, at);
        if (next !== at) { at = next; continue; }
        if (/\\s/.test(text[at]) || text[at] === ';') { at++; continue; }
        if (text[at] === '}') return false;
        start = at;
        while (at < to) {
          next = skip(text, at);
          if (next !== at) { at = next; continue; }
          if (text[at] === '{' || text[at] === ';') break;
          at++;
        }
        if (text[at] !== '{' || at >= to) { at++; continue; }
        close = closeOf(text, at);
        if (close < 0 || close > to) return false;
        for (end = at; end > start && /\\s/.test(text[end - 1]); end--);
        head = /^@([-\\w]+)\\s*/.exec(text.slice(start, end));
        kind = head ? head[1].toLowerCase() : 'style';
        if (kind === 'style') {
          if (text.slice(at + 1, close).indexOf('{') >= 0) return false;
          items.push({ kind: kind, parents: parents, from: start, selFrom: start, selTo: end, bodyFrom: at + 1, bodyTo: close });
        } else if (GROUPS.some(function (group) { return group[1] === kind; })) {
          item = { kind: kind, parents: parents, from: start, condFrom: start + head[0].length, condTo: end };
          items.push(item);
          if (!walk(at + 1, close, parents.concat(item))) return false;
        }
        at = close + 1;
      }
      return true;
    }
    return walk(0, text.length, []) ? items : null;
  }
  function synthesize(flat) {
    var text = '', items = [], open = [];
    function close(depth) { while (open.length > depth) { open.pop(); text += '}\\n'; } }
    flat.forEach(function (node) {
      var item = { kind: node.kind, rule: node.rule };
      close(node.depth);
      item.parents = open.slice();
      item.from = text.length;
      if (node.kind === 'style') {
        item.selFrom = text.length; text += selectorOf(node.rule); item.selTo = text.length;
        text += ' {'; item.bodyFrom = text.length; text += bodyOf(node.rule); item.bodyTo = text.length;
        text += '}\\n';
      } else {
        text += '@' + node.kind + ' '; item.condFrom = text.length; text += conditionOf(node.rule); item.condTo = text.length;
        text += ' {\\n'; open.push(item);
      }
      items.push(item);
    });
    close(0);
    return { text: text, items: items };
  }
  function load(sheet, inline) {
    var node = sheet.ownerNode;
    var read = inline ? Promise.resolve(node.textContent)
      : Promise.resolve().then(function () { return original.text.call(css, { styleSheetId: sheet.styleSheetId }); }).then(function (answer) { return answer.text; });
    return read.then(function (text) { return text ? { text: text, items: null } : null; }, function () { return null; });
  }
  // What the sheet's file said when it was read, read again when its <link> points elsewhere or its <style> text changes, and read again after a failure.
  function sourceOf(sheet) {
    var node = sheet.ownerNode, inline = !sheet.href && node && node.tagName === 'STYLE';
    var key = inline ? node.textContent : (node && node.getAttribute && node.getAttribute('href')) || sheet.href || '';
    var kept = sources.get(sheet);
    if (!kept || kept.key !== key) {
      kept = { key: key, loading: load(sheet, inline) };
      sources.set(sheet, kept);
      kept.loading.then(function (found) { if (!found && sources.get(sheet) === kept) sources.delete(sheet); });
    }
    return kept.loading;
  }
  // The text the pane works on for a sheet, with each rule's offsets: the file when every rule of it agrees with the live CSSOM, else the rebuilt one.
  function layout(sheet) {
    var flat = outlineOf(sheet);
    return sourceOf(sheet).then(function (source) {
      var items = source && (source.items = source.items || parse(source.text)), view;
      if (items && agrees(source.text, items, flat)) {
        items.forEach(function (item, at) { item.rule = flat[at].rule; });
        view = { text: source.text, items: items, source: source };
      } else view = synthesize(flat);
      view.starts = [0];
      for (var at = view.text.indexOf('\\n'); at >= 0; at = view.text.indexOf('\\n', at + 1)) view.starts.push(at + 1);
      shown.set(sheet, view.text);
      return view;
    });
  }
  // The sheet as an edit must see it: the very text the pane showed. When the page changed a rule since, the edit is refused instead of written over what the page holds now.
  function current(sheet) {
    var prior = shown.get(sheet);
    return layout(sheet).then(function (view) {
      if (prior !== undefined && prior !== view.text) throw new Error('The page changed this style sheet: select the element again');
      return view;
    });
  }
  function where(view, offset) {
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
  // A container query applies to the nearest ancestor that is a container (named, when the query names one). Only size queries in pixels joined by "and" are measured here;
  // any other query is not claimed as applying, because showing a rule that does not apply is worse than leaving out one that is hard to read.
  function containerOf(node, name) {
    var style;
    for (var host = node.parentElement; host; host = host.parentElement) {
      style = window.getComputedStyle(host);
      if (style.containerType && style.containerType !== 'normal' && (!name || (' ' + style.containerName + ' ').indexOf(' ' + name + ' ') >= 0)) return host;
    }
  }
  function containerActive(node, rule) {
    var host = containerOf(node, rule.containerName), style, size;
    if (!host) return false;
    style = window.getComputedStyle(host);
    size = { width: host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), height: host.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) };
    return String(rule.conditionText).split(/\\s+and\\s+/i).every(function (part) {
      var match = /^\\(\\s*(min-|max-)?(width|height)\\s*:\\s*([\\d.]+)px\\s*\\)$/.exec(part.trim()), actual, limit;
      if (!match) return false;
      actual = size[match[2]]; limit = parseFloat(match[3]);
      return match[1] === 'min-' ? actual >= limit : match[1] === 'max-' ? actual <= limit : actual === limit;
    });
  }
  // A layer block has no condition of its own: its rules apply wherever they match. Media and supports are asked of the page; a container is measured.
  function active(item, node) {
    return item.parents.every(function (group) {
      try {
        if (group.kind === 'media') return window.matchMedia(conditionOf(group.rule)).matches;
        if (group.kind === 'supports') return supportsNow(conditionOf(group.rule));
        if (group.kind === 'container') return containerActive(node, group.rule);
        return true;
      } catch (e) { return group.kind !== 'container'; }
    });
  }
  function specificity(selector) {
    var elements = (selector.match(/::[-\\w]+/g) || []).length;
    var plain = selector.replace(/::[-\\w]+/g, '').replace(/\\([^)]*\\)/g, '').replace(/\\[[^\\]]*\\]/g, '.a');
    var ids = (plain.match(/#[-\\w]+/g) || []).length, classes = (plain.match(/\\.[-\\w]+|:[-\\w]+/g) || []).length;
    var types = elements + (plain.replace(/[#.:][-\\w]+/g, ' ').match(/(^|[\\s>+~])[a-zA-Z][-\\w]*/g) || []).length;
    return ids * 65536 + classes * 256 + types;
  }
  function matchesOf(node, view, item) {
    var found = [], top = 0;
    selectorListOf(view, item).selectors.forEach(function (selector, at) {
      var matches = false;
      try { matches = node.matches(selector.text); } catch (e) {}
      if (matches) { found.push(at); top = Math.max(top, specificity(selector.text)); }
    });
    return { selectors: found, specificity: top };
  }
  function announceSheet(sheet) {
    chobitsu.onMessage(JSON.stringify({ method: 'CSS.styleSheetAdded', params: { header: { styleSheetId: sheet.styleSheetId, frameId: '1', sourceURL: '', origin: 'inspector', title: '', disabled: false, isInline: false, isMutable: true,
      isConstructed: false, startLine: 0, startColumn: 0, length: 0, endLine: 0, endColumn: 0 } } }));
  }
  function restyle(edit) {
    var sheet = sheetOf(edit.styleSheetId);
    if (!sheet) return Promise.resolve(original.edit.call(css, { edits: [edit] }).styles[0]);
    return current(sheet).then(function (view) {
      var from = offsetOf(view, edit.range.startLine, edit.range.startColumn), to = offsetOf(view, edit.range.endLine, edit.range.endColumn), body, item;
      view.items.forEach(function (candidate) { if (candidate.kind === 'style' && from >= candidate.bodyFrom && from <= candidate.bodyTo) item = candidate; });
      if (!item) return original.edit.call(css, { edits: [edit] }).styles[0];
      body = view.text.slice(item.bodyFrom, from) + edit.text + view.text.slice(Math.min(to, item.bodyTo), item.bodyTo);
      item.rule.style.cssText = body;
      if (view.source) { view.source.text = view.text.slice(0, item.bodyFrom) + body + view.text.slice(item.bodyTo); view.source.items = null; }
      else bodies.set(item.rule, { text: body, applied: item.rule.style.cssText });
      return layout(sheet).then(function (next) { return styleOf(next, itemOf(next, item.rule)); });
    });
  }
  chobitsu.register('CSS', {
    getMatchedStylesForNode: function (params) {
      return Promise.resolve(original.matched.call(css, params)).then(function (answer) {
        var node = chobitsu.domain('DOM').getNode({ nodeId: params.nodeId }).node, sheets = [];
        for (var at = 0; at < document.styleSheets.length; at++) if (document.styleSheets[at].styleSheetId) sheets.push(document.styleSheets[at]);
        return Promise.all(sheets.map(layout)).then(function (views) {
          var found = [];
          views.forEach(function (view) {
            view.items.forEach(function (item) {
              var match;
              if (item.kind !== 'style' || !active(item, node)) return;
              match = matchesOf(node, view, item);
              if (match.selectors.length) found.push({ order: found.length, specificity: match.specificity, matchingSelectors: match.selectors, rule: ruleOf(view, item) });
            });
          });
          answer.matchedCSSRules = found.sort(function (a, b) { return a.specificity - b.specificity || a.order - b.order; }).map(function (item) { return { matchingSelectors: item.matchingSelectors, rule: item.rule }; });
          return answer;
        });
      });
    },
    getStyleSheetText: function (params) {
      var sheet = sheetOf(params.styleSheetId);
      if (!sheet) return original.text.call(css, params);
      return layout(sheet).then(function (view) { return { text: view.text }; });
    },
    setStyleTexts: function (params) {
      return serial(function () {
        return params.edits.reduce(function (chain, edit) {
          return chain.then(function (styles) { return restyle(edit).then(function (style) { styles.push(style); return styles; }); });
        }, Promise.resolve([])).then(function (styles) { return { styles: styles }; });
      });
    },
    setRuleSelector: function (params) {
      var sheet = sheetOf(params.styleSheetId);
      if (!sheet) throw new Error('Style sheet not found');
      document.createDocumentFragment().querySelector(params.selector);
      return serial(function () {
        return current(sheet).then(function (view) {
          var from = offsetOf(view, params.range.startLine, params.range.startColumn), item;
          view.items.forEach(function (candidate) { if (candidate.kind === 'style' && from >= candidate.selFrom && from <= candidate.selTo) item = candidate; });
          if (!item) throw new Error('Rule not found');
          item.rule.selectorText = params.selector;
          if (view.source) { view.source.text = view.text.slice(0, item.selFrom) + params.selector + view.text.slice(item.selTo); view.source.items = null; }
          else selectors.set(item.rule, { text: params.selector, applied: item.rule.selectorText });
          return layout(sheet).then(function (next) { return { selectorList: selectorListOf(next, itemOf(next, item.rule)) }; });
        });
      });
    },
    createStyleSheet: function () {
      var style;
      if (!inspectorSheet) {
        style = document.createElement('style');
        (document.head || document.documentElement).appendChild(style);
        inspectorSheet = style.sheet;
        inspectorSheet.styleSheetId = 'runner-inspector';
        announceSheet(inspectorSheet);
      }
      return { styleSheetId: inspectorSheet.styleSheetId };
    },
    addRule: function (params) {
      var sheet = sheetOf(params.styleSheetId);
      if (!sheet) throw new Error('Style sheet not found');
      return serial(function () {
        return current(sheet).then(function (view) {
          var at = offsetOf(view, params.location.startLine, params.location.startColumn), before, index, rule;
          view.items.forEach(function (item) { if (!item.parents.length && item.from < at) before = item; });
          index = before ? Array.prototype.indexOf.call(sheet.cssRules, before.rule) + 1 : 0;
          sheet.insertRule(params.ruleText, index);
          rule = sheet.cssRules[index];
          if (view.source) { view.source.text = view.text.slice(0, at) + params.ruleText + view.text.slice(at); view.source.items = null; }
          return layout(sheet).then(function (next) {
            var item = itemOf(next, rule);
            if (!item) throw new Error('Rule not added');
            return { rule: ruleOf(next, item) };
          });
        });
      });
    },
  });
})(window.chobitsu);`;
