import { formattedText, shapeOf } from '../../body/model/format';
import { FORMAT_MAX } from '../../body/constants/format.constants.ts';
import { bytesText } from '../../../../../../../../src/shared/domain/values/size/bytes.mjs';
import type { Body, Detail } from '../types/request-detail.types';

/** The request as plain text for Salvar logs: everything the screen shows, bodies included. */
export function requestAsText(detail: Detail) {
  const headers = (value: Record<string, string>) => Object.entries(value).map(([name, text]) => `    ${name}: ${text}`).join('\n') || '    (nenhum)';
  const body = (value: Body) => value.kind === 'empty' ? '    (vazio)' : value.kind === 'unavailable' ? '    (conteúdo não disponível: o aparelho não o entregou)' : value.kind === 'binary' ? `    ${value.contentType ?? 'binário'} · ${bytesText(value.size)} (arquivo não incluído)` : (value.text ?? '').split('\n').map(line => `    ${line}`).join('\n');
  return [`  ${detail.method} ${detail.url}`, `  ${detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : detail.status ?? 'Sem resposta'}${detail.durationMs === undefined ? '' : ` · ${Math.round(detail.durationMs)} ms`}`,
    '  Cabeçalhos da requisição', headers(detail.requestHeaders), '  Enviado', body(detail.request), '  Cabeçalhos da resposta', headers(detail.responseHeaders), '  Resposta', body(detail.response)].join('\n');
}

/** The body as the Formatado view shows it (what Copiar resposta takes), or as it came when there is no better form. */
const pretty = (body: Body) => {
  if (body.text === undefined) return null;
  const shape = body.kind === 'json' ? 'json' : shapeOf(body.text, body.contentType);
  return body.size > FORMAT_MAX ? body.text : formattedText(body.text, shape) ?? body.text;
};
export const responseCopyText = (detail: Detail) => pretty(detail.response);
export const requestCopyText = (detail: Detail) => [`${detail.method} ${detail.url}`, ...Object.entries(detail.requestHeaders).map(([name, value]) => `${name}: ${value}`), ...(detail.request.text ? ['', detail.request.text] : [])].join('\n');

export const durationText = (ms: number) => ms >= 1000 ? `${(ms / 1000).toFixed(2).replace('.', ',')} s` : `${Math.round(ms)} ms`;
