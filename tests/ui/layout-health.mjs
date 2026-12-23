/** Runs inside the page: what a person would call broken on the screen now, one line each. */
export function layoutProblems() {
  const problems = [], root = document.documentElement;
  const nameOf = node => `${node.tagName.toLowerCase()}${node.className && typeof node.className === 'string' ? `.${node.className.trim().split(/\s+/).join('.')}` : ''} "${(node.getAttribute('aria-label') ?? node.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const visible = node => { const box = node.getBoundingClientRect(); return box.width > 1 && box.height > 1 && node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); };
  const readable = node => !node.closest('.sr-only, .visually-hidden, .skip-link, [aria-hidden="true"], canvas, svg');
  const scrolls = node => { for (let at = node.parentElement; at && at !== document.body; at = at.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(at).overflowX)) return at; return null; };
  if (root.scrollWidth - root.clientWidth > 1) {
    const wide = [...document.querySelectorAll('body *')].filter(node => visible(node) && !scrolls(node) && node.getBoundingClientRect().right > root.clientWidth + 1);
    problems.push(`a página passa da largura em ${root.scrollWidth - root.clientWidth}px: ${wide.filter(node => !wide.some(other => other !== node && node.contains(other))).slice(0, 2).map(nameOf).join('; ')}`);
  }
  const nodes = [...document.querySelectorAll('body *')].filter(node => readable(node) && visible(node));
  for (const node of nodes) {
    const style = getComputedStyle(node), box = node.getBoundingClientRect();
    const ownText = [...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim());
    if (ownText && /hidden|clip/.test(style.overflowX) && style.textOverflow !== 'ellipsis' && node.scrollWidth - node.clientWidth > 2) problems.push(`texto cortado: ${nameOf(node)}`);
    if (ownText && style.textOverflow === 'ellipsis' && node.scrollWidth - node.clientWidth > 2 && !node.closest('[title]') && !node.closest('[aria-label]')) problems.push(`nome com reticências e sem o texto inteiro: ${nameOf(node)}`);
    if (ownText && !scrolls(node) && (box.right > root.clientWidth + 1 || box.left < -1)) problems.push(`fora da janela: ${nameOf(node)}`);
    if (ownText && box.width < 24 && node.textContent.trim().length > 6 && box.height > 60) problems.push(`texto espremido: ${nameOf(node)}`);
  }
  const controls = nodes.filter(node => node.matches('button, a[href], input:not([type=radio]):not([type=checkbox]), select, textarea, summary'));
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    const [a, b] = [controls[i], controls[j]];
    if (a.contains(b) || b.contains(a) || a.closest('dialog, [popover], [role=dialog]') !== b.closest('dialog, [popover], [role=dialog]')) continue;
    const [x, y] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
    if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 4 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 4 && a.parentElement === b.parentElement) problems.push(`um em cima do outro: ${nameOf(a)} e ${nameOf(b)}`);
  }
  return [...new Set(problems)];
}
