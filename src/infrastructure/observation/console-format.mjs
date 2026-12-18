/**
 * The console's own substitutions, as DevTools applies them: %s %d %i %f %o %O take the next argument, %c takes one and shows nothing
 * (the page's CSS is not text), %% is a percent sign. Self-contained: the page script embeds its source, so every origin follows the same rule.
 * `show` turns one argument into text. @returns {{ items: unknown[], text: string }} the arguments that remain to show and the line.
 */
export function formatConsole(items, show) {
  var first = items[0], at = 1, head;
  if (typeof first === 'string' && first.indexOf('%') !== -1) {
    head = first.replace(/%([sdifoOc%])/g, function (whole, kind) {
      if (kind === '%') return '%';
      if (at >= items.length) return whole;
      var value = items[at++];
      if (kind === 'c') return '';
      if (kind === 'd' || kind === 'i') return typeof value === 'number' ? String(kind === 'i' ? Math.trunc(value) : value) : 'NaN';
      if (kind === 'f') return typeof value === 'number' ? String(value) : 'NaN';
      return show(value);
    });
    items = [head].concat(items.slice(at));
  }
  return { items: items, text: items.map(show).join(' ') };
}
