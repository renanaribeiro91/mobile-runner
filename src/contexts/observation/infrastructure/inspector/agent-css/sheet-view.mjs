// @ts-check
/** The one text the pane works on for a sheet: its file, or one rebuilt from the page's rules. Text spliced into the page script by `agent-css.mjs`. */
export const cssSheetView = `  function synthesize(flat) {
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
`;
