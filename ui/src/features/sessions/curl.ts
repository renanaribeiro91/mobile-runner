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
