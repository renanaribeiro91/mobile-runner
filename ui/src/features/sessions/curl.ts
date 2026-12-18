export type CurlRequest = { method: string; url: string; requestHeaders: Record<string, string>; request: { kind: string; size: number; text?: string } };

const control = /[\u0000-\u0008\u000b-\u001f\u007f]/;
export function shellQuote(value: string) {
  if (!control.test(value)) return `'${value.replace(/'/g, "'\\''")}'`;
  const escaped = value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    .replace(/[\u0000-\u001f\u007f]/g, char => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`);
  return `$'${escaped}'`;
}

/** Like "Copy as cURL (bash)": every header, the body for any method that has one, and a note where a binary body cannot travel as text. */
export function curlCommand(detail: CurlRequest) {
  const body = detail.request.text !== undefined && detail.request.kind !== 'empty' && detail.request.kind !== 'binary' ? detail.request.text : undefined;
  const method = detail.method.toUpperCase();
  const parts = ['curl ' + shellQuote(detail.url)];
  if (method !== 'GET' && !(method === 'POST' && body !== undefined)) parts.push(`-X ${shellQuote(method)}`);
  for (const [name, value] of Object.entries(detail.requestHeaders)) parts.push(`-H ${shellQuote(`${name}: ${value}`)}`);
  if (body !== undefined) parts.push(`--data-raw ${shellQuote(body)}`);
  const text = parts.join(' \\\n  ');
  return detail.request.kind === 'binary' ? `${text}\n# O corpo enviado é binário (${detail.request.size} bytes): use --data-binary @arquivo com o arquivo salvo.` : text;
}

const bodyOf = (detail: CurlRequest) => detail.request.text !== undefined && detail.request.kind !== 'empty' && detail.request.kind !== 'binary' ? detail.request.text : undefined;

/** Like "Copy as cURL (cmd)": double quotes, the quote escaped with a backslash, % kept from expanding and a line break written as the shell reads it. */
export function curlWindows(detail: CurlRequest) {
  const quote = (value: string) => `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/%/g, '"^%"').replace(/\r?\n/g, '"^\n\n"')}"`;
  const body = bodyOf(detail), method = detail.method.toUpperCase();
  const parts = ['curl ' + quote(detail.url)];
  if (method !== 'GET' && !(method === 'POST' && body !== undefined)) parts.push(`-X ${quote(method)}`);
  for (const [name, value] of Object.entries(detail.requestHeaders)) parts.push(`-H ${quote(`${name}: ${value}`)}`);
  if (body !== undefined) parts.push(`--data-raw ${quote(body)}`);
  return parts.join(' ^\n  ');
}

/** Like "Copy as fetch": the same request as JavaScript the page can run in a console. */
export function fetchCode(detail: CurlRequest) {
  const body = bodyOf(detail);
  const init = [`  "headers": ${JSON.stringify(detail.requestHeaders, null, 2).replace(/\n/g, '\n  ')}`, ...(body !== undefined ? [`  "body": ${JSON.stringify(body)}`] : []), `  "method": ${JSON.stringify(detail.method.toUpperCase())}`];
  return `fetch(${JSON.stringify(detail.url)}, {\n${init.join(',\n')}\n});`;
}
