/** Opens every collapsed section around an element, scrolls it into view and focuses it (or `fieldId`, when given). */
export function reveal(anchorId: string, fieldId?: string) {
  const anchor = document.getElementById(anchorId);
  for (let node = anchor?.parentElement; node; node = node.parentElement) if (node instanceof HTMLDetailsElement) node.open = true;
  anchor?.scrollIntoView({ block: 'center' });
  (fieldId ? document.getElementById(fieldId) : anchor)?.focus();
}
