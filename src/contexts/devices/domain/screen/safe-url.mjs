// @ts-check

/** Address without credentials, query or fragment. @param {string} raw */
export function safeUrl(raw) {
  try { const url = new URL(raw); return ['http:', 'https:'].includes(url.protocol) ? { url: `${url.origin}${url.pathname}`, path: url.pathname } : null; } catch { return null; }
}
