// @ts-check
/** Reads the text of a style sheet: declarations, blocks and rules, with the place of each one. Text spliced into the page script by `agent-css.mjs`. */
export const cssTextReading = `  function skip(text, at) {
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
`;
