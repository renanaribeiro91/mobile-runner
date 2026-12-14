import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { errorOf, messageFor } from '../../runner-error';
import { CopyActions } from './CopyActions';
import { JsonTree, parseJsonNode } from './ValueTree';
import { statusTone } from './log-model';

type Body = { kind: 'empty' | 'unavailable' | 'json' | 'text' | 'binary'; announced?: number; size: number; contentType?: string; text?: string };
export type Detail = { method: string; url: string; status?: number; durationMs?: number; failed?: boolean; errorText?: string; bodiesNotStored?: string;
  requestHeaders: Record<string, string>; responseHeaders: Record<string, string>; request: Body; response: Body };

/** The request as plain text for Salvar logs: everything the screen shows, bodies included. */
export function requestAsText(detail: Detail) {
  const headers = (value: Record<string, string>) => Object.entries(value).map(([name, text]) => `    ${name}: ${text}`).join('\n') || '    (nenhum)';
  const body = (value: Body) => value.kind === 'empty' ? '    (vazio)' : value.kind === 'unavailable' ? '    (conteúdo não disponível: o aparelho não o entregou)' : value.kind === 'binary' ? `    ${value.contentType ?? 'binário'} · ${sizeText(value.size)} (arquivo não incluído)` : (value.text ?? '').split('\n').map(line => `    ${line}`).join('\n');
  return [`  ${detail.method} ${detail.url}`, `  ${detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : detail.status ?? 'Sem resposta'}${detail.durationMs === undefined ? '' : ` · ${Math.round(detail.durationMs)} ms`}`,
    '  Cabeçalhos da requisição', headers(detail.requestHeaders), '  Enviado', body(detail.request), '  Cabeçalhos da resposta', headers(detail.responseHeaders), '  Resposta', body(detail.response)].join('\n');
}

const pretty = (body: Body) => {
  if (body.text === undefined) return null;
  if (body.kind !== 'json') return body.text;
  try { return JSON.stringify(JSON.parse(body.text), null, 2); } catch { return body.text; }
};
export const responseCopyText = (detail: Detail) => pretty(detail.response);
export const requestCopyText = (detail: Detail) => [`${detail.method} ${detail.url}`, ...Object.entries(detail.requestHeaders).map(([name, value]) => `${name}: ${value}`), ...(detail.request.text ? ['', detail.request.text] : [])].join('\n');

const ROW = 18;
const MAX_ROW_CHARS = 4000;
const sizeText = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

/** Large text without a large page: only the lines in view exist in the DOM. */
function BodyText({ text, label }: { text: string; label: string }) {
  const parent = useRef<HTMLElement>(null);
  const lines = text.split('\n');
  const virtualizer = useVirtualizer({ count: lines.length, getScrollElement: () => parent.current, estimateSize: () => ROW, overscan: 20 });
  // biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável: precisa de foco para rolar pelo teclado.
  return <section ref={parent} className="request-body" aria-label={label} tabIndex={0} data-testid="request-body" style={{ height: lines.length * ROW }}>
    <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
      {virtualizer.getVirtualItems().map(row => <div key={row.key} className="request-line" style={{ transform: `translateY(${row.start}px)` }}>
        {lines[row.index].length > MAX_ROW_CHARS ? `${lines[row.index].slice(0, MAX_ROW_CHARS)}…` : lines[row.index]}</div>)}
    </div>
  </section>;
}

const FORMAT_LIMIT = 200 * 1024;
const TREE_LIMIT = 2 * 1024 * 1024;

function BodyView({ body, label, save }: { body: Body; label: string; save(): void }) {
  const [raw, setRaw] = useState(body.size > FORMAT_LIMIT);
  const [failed, setFailed] = useState(false);
  const tree = useMemo(() => body.kind === 'json' && !raw && body.text ? parseJsonNode(body.text) : null, [body, raw]);
  if (body.kind === 'empty') return <p className="hint">Sem conteúdo.</p>;
  if (body.kind === 'unavailable') return <p className="hint">Conteúdo não disponível: o aparelho informou {sizeText(body.announced ?? 0)}, mas não entregou o conteúdo ao Runner (comum em arquivos que o próprio app serve).</p>;
  if (body.kind === 'binary') return <p className="hint">{body.contentType ?? 'Conteúdo binário'} · {sizeText(body.size)} <button type="button" className="link" onClick={save}><Download size={14} aria-hidden="true" />Salvar arquivo</button></p>;
  return <>
    <div className="request-meta">
      <span>{body.contentType ?? 'texto'} · {sizeText(body.size)}</span>
      {body.kind === 'json' && body.size <= TREE_LIMIT && <fieldset className="segmented"><legend className="sr-only">Formato do conteúdo</legend>
        <button type="button" className="segment" aria-pressed={!raw} onClick={() => setRaw(false)}>Formatado</button>
        <button type="button" className="segment" aria-pressed={raw} onClick={() => setRaw(true)}>Texto</button>
      </fieldset>}
      {failed && <span role="alert">Não foi possível copiar.</span>}
      <CopyActions label="Ações do conteúdo" onFail={() => setFailed(true)} actions={[{ id: 'body', label: 'Copiar conteúdo', Icon: Copy, text: body.text ?? '' }]} />
    </div>
    {tree ? <JsonTree node={tree} /> : <BodyText text={body.text ?? ''} label={label} />}
  </>;
}

const Headers = ({ headers }: { headers: Record<string, string> }) => Object.keys(headers).length
  ? <dl className="request-headers">{Object.entries(headers).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  : <p className="hint">Sem cabeçalhos.</p>;

/** What the app sent and received, complete, loaded when the line is opened (never with the list). */
export function RequestDetail({ sessionId, id, onLoad }: { sessionId: string; id: string; onLoad?: (detail: Detail | null) => void }) {
  const [detail, setDetail] = useState<Detail | null | undefined>(undefined);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let live = true;
    window.runner.invoke('session.request', { sessionId, id }).then(
      result => { if (live) { setDetail(result as Detail | null); onLoad?.(result as Detail | null); } },
      error => { if (live) setFailure(messageFor(errorOf(error).code)); });
    return () => { live = false; };
  }, [sessionId, id, onLoad]);
  const save = (part: 'request' | 'response') => () => { void window.runner.invoke('session.requestSave', { sessionId, id, part }).catch(error => setFailure(messageFor(errorOf(error).code))); };
  if (failure) return <p role="alert">{failure}</p>;
  if (detail === undefined) return <p className="hint">Carregando…</p>;
  if (detail === null) return <p className="hint">Os detalhes desta requisição não estão mais disponíveis.</p>;
  const status = detail.failed ? 'falhou' : String(detail.status ?? 'sem resposta');
  return <div className="request-detail" data-testid="request-detail">
    <p className="request-url"><b>{detail.method}</b> <span>{detail.url}</span></p>
    <p className="request-summary">
      <span className="log-status" data-tone={statusTone(status)}>{detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : detail.status ?? 'Sem resposta'}</span>
      {detail.durationMs !== undefined && <span>{Math.round(detail.durationMs)} ms</span>}
      <span>{sizeText(detail.response.kind === 'unavailable' ? detail.response.announced ?? 0 : detail.response.size)}</span>
    </p>
    {detail.bodiesNotStored && <p className="hint">Conteúdo de {detail.bodiesNotStored} não é guardado: não termina enquanto a página está aberta.</p>}
    <details><summary>Cabeçalhos da requisição</summary><Headers headers={detail.requestHeaders} /></details>
    <details><summary>Cabeçalhos da resposta</summary><Headers headers={detail.responseHeaders} /></details>
    <details><summary>Enviado</summary><BodyView body={detail.request} label="Conteúdo enviado" save={save('request')} /></details>
    <details open><summary>Resposta</summary><BodyView body={detail.response} label="Conteúdo da resposta" save={save('response')} /></details>
  </div>;
}
