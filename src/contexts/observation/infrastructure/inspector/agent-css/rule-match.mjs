// @ts-check
/** Which rules apply to an element, and with what weight. Text spliced into the page script by `agent-css.mjs`. */
export const cssRuleMatch = `  // A container query applies to the nearest ancestor that is a container (named, when the query names one). Only size queries in pixels joined by "and" are measured here;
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
`;
