// @ts-check
export function sanitizeLogEvent(event) {
  let message;
  try {
    message = String(event.message ?? '')
      // Strip terminal control sequences before matching keys/credentials.
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
      .replace(/-----BEGIN ([A-Z0-9 ]+)-----[\s\S]*?-----END \1-----/g, '[redigido]')
      .replace(/\b(Authorization|Proxy-Authorization|Cookie|Set-Cookie|X-API-Key|Api-Key|X-Auth-Token)\s*:[^\r\n]*/gi, '$1: [redigido]')
      .replace(/\b(Bearer|Basic)\s+[^\s,;"']+/gi, '$1 [redigido]')
      // Quoted JSON keys, env assignments and command-line key/value pairs.
      .replace(/(["'])(?:_authToken|access_token|refresh_token|id_token|session_token|token|api[_-]?key|client_secret|password|passwd|secret|private_key)\1\s*:\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,}\]]+)/gi, '$1[redigido]$1: "[redigido]"')
      .replace(/\b([\w.-]*(?:cred(?:ential)?s?|username|password))\s*[:=]\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&]+)/gi, '$1=[redigido]')
      .replace(/\b(_authToken|access_token|refresh_token|id_token|session_token|token|api[_-]?key|client_secret|password|passwd|secret|private_key)\s*[:=]\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&]+)/gi, '$1=[redigido]')
      .replace(/(--(?:access-token|refresh-token|token|api-key|client-secret|password|secret))\s+[^\s,;"']+/gi, '$1 [redigido]')
      .replace(/\b(https?:\/\/)[^\s/?#@]+@/gi, '$1[redigido]@')
      .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1?[redigido]');
  } catch {
    // An unprintable/hostile message must never bypass sanitization.
    message = '[redigido]';
  }
  return { ...event, message };
}

const CREDENTIAL_KEY = /user(name)?|pass(word)?|token|secret|cred|api[_.-]?key|auth/i;
const VARIABLE_REFERENCE = /\$\{[^}]*\}|\$\w+|%\w+%/g;

/** Valores literais de credencial de um .properties: o que o app versionou e o Runner nunca pode deixar escapar. Referência a variável não é segredo. */
export function propertyCredentialValues(text) {
  const values = [];
  for (const line of text.split(/\r?\n/)) {
    const entry = /^\s*([^#!=:\s][^=:]*)[=:](.*)$/.exec(line);
    if (!entry || !CREDENTIAL_KEY.test(entry[1])) continue;
    const value = entry[2].trim().replace(/^(["'])(.*)\1$/, '$2');
    if (value.length >= 4 && value.replace(VARIABLE_REFERENCE, '').trim() !== '') values.push(value);
  }
  return values.sort((a, b) => b.length - a.length);
}

const valuePatterns = new WeakMap();
/** Hides every known secret value in one linear pass; the list stays longest first, so a value never leaks around a shorter one it contains. */
export function redactValues(text, values) {
  const found = values.filter(Boolean);
  if (!found.length) return text;
  let cached = valuePatterns.get(values);
  if (cached?.size !== values.length) {
    cached = { size: values.length, pattern: new RegExp(found.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') };
    valuePatterns.set(values, cached);
  }
  return text.replace(cached.pattern, '[redigido]');
}
