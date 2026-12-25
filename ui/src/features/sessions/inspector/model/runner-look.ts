/** The Runner's own colours, handed to the DevTools frontend in the address so it wears the same surfaces, lines and text instead of its own grays. */
export const runnerTokens = () => { const style = getComputedStyle(document.documentElement); const read = (name: string) => style.getPropertyValue(name).trim();
  return encodeURIComponent(JSON.stringify({ base: read('--surface-2'), panel: read('--surface'), raised: read('--surface-hover'), selected: read('--surface-active'), line: read('--line'), text: read('--text'), muted: read('--muted'), accent: read('--accent') })); };

/** The DevTools frontend follows the Runner's theme: the resolved dark or light, read from the page. */
export const runnerTheme = () => { const theme = document.documentElement.dataset.theme; return theme === 'light' || (theme === 'auto' && !matchMedia('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark'; };
