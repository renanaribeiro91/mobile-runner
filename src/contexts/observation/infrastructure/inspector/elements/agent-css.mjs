// @ts-check
import { cssTextReading } from '../agent-css/css-text.mjs';
import { cssPageRules } from '../agent-css/page-rules.mjs';
import { cssRuleAnswer } from '../agent-css/rule-answer.mjs';
import { cssRuleMatch } from '../agent-css/rule-match.mjs';
import { cssSheetView } from '../agent-css/sheet-view.mjs';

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
${cssPageRules}${cssTextReading}${cssSheetView}${cssRuleAnswer}${cssRuleMatch}  function announceSheet(sheet) {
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
