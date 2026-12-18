import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { explain } from '../../runner-error';
import { CopyActions } from './CopyActions';
import { Field } from './LogFlyout';
import { JsonTree, parseJsonNode } from './ValueTree';
import { statusLabel, statusTone } from './log-model';
import { FORMAT_LIMIT, FORMAT_MAX, base64Info, formattedText, queryOf, shapeOf, pairs, type Shape } from './format';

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

/** The body as the Formatado view shows it (what Copiar resposta takes), or as it came when there is no better form. */
const pretty = (body: Body) => {
  if (body.text === undefined) return null;
  const shape = body.kind === 'json' ? 'json' : shapeOf(body.text, body.contentType);
  return body.size > FORMAT_MAX ? body.text : formattedText(body.text, shape) ?? body.text;
};
export const responseCopyText = (detail: Detail) => pretty(detail.response);
export const requestCopyText = (detail: Detail) => [`${detail.method} ${detail.url}`, ...Object.entries(detail.requestHeaders).map(([name, value]) => `${name}: ${value}`), ...(detail.request.text ? ['', detail.request.text] : [])].join('\n');

const ROW = 18;
const MAX_ROW_CHARS = 4000;
const durationText = (ms: number) => ms >= 1000 ? `${(ms / 1000).toFixed(2).replace('.', ',')} s` : `${Math.round(ms)} ms`;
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

const shapeNames: Record<Shape, string> = { json: 'JSON', xml: 'XML', html: 'HTML', css: 'CSS', js: 'JavaScript', form: 'Formulário', base64: 'Base64', text: 'Texto' };

/** Name and value rows, decoded: a query string or a form body as a table. */
function PairsTable({ rows, onFail }: { rows: [string, string][]; onFail: () => void }) {
  return <dl className="log-fields request-pairs" data-testid="pairs-table">
    {rows.slice(0, 500).map(([name, value], at) => <Field key={`${name}-${at}`} label={name} value={value} onFail={onFail} />)}
    {rows.length > 500 && <p className="hint">Mostrando 500 de {rows.length}.</p>}
  </dl>;
}

/** A section that builds its content only once it is open: a closed block costs nothing. */
function Section({ title, open: initial = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>{title}</summary>{open && children}</details>;
}

/** One body in its best form (like the {} of DevTools): Formatado by type, Original as it came; Copiar follows the view on. Heavy ones open as they came and format on the click. */
export function BodyView({ body, label, save, onFail }: { body: Body; label: string; save(): void; onFail: () => void }) {
  const text = body.text ?? '';
  const shape = useMemo<Shape>(() => body.kind === 'json' ? 'json' : shapeOf(text, body.contentType), [body.kind, text, body.contentType]);
  const canFormat = shape !== 'text' && body.size <= FORMAT_MAX;
  const [raw, setRaw] = useState(body.size > FORMAT_LIMIT || !canFormat);
  const tree = useMemo(() => shape === 'json' && !raw && canFormat && text ? parseJsonNode(text) : null, [shape, raw, canFormat, text]);
  const shown = useMemo(() => !raw && canFormat && shape !== 'json' && shape !== 'form' ? formattedText(text, shape) : null, [raw, canFormat, shape, text]);
  const table = useMemo(() => !raw && canFormat && shape === 'form' ? pairs(text) : null, [raw, canFormat, shape, text]);
  const decoded = useMemo(() => !raw && canFormat && shape === 'base64' ? base64Info(text) : null, [raw, canFormat, shape, text]);
  if (body.kind === 'empty') return <p className="hint">Sem conteúdo.</p>;
  if (body.kind === 'unavailable') return <p className="hint">Conteúdo não disponível: o aparelho informou {sizeText(body.announced ?? 0)}, mas não entregou o conteúdo ao Runner (comum em arquivos que o próprio app serve).</p>;
  if (body.kind === 'binary') return <p className="hint">{body.contentType ?? 'Conteúdo binário'} · {sizeText(body.size)} <button type="button" className="link" onClick={save}><Download size={14} aria-hidden="true" />Salvar arquivo</button></p>;
  const copyText = () => raw || !canFormat ? text : (shape === 'json' && !tree ? text : formattedText(text, shape) ?? text);
  return <>
    <div className="request-meta">
      <span>{body.contentType ?? 'texto'} · {sizeText(body.size)}{canFormat && ` · ${shapeNames[shape]}`}</span>
      {canFormat && <fieldset className="segmented"><legend className="sr-only">Formato do conteúdo</legend>
        <button type="button" className="segment" aria-pressed={!raw} onClick={() => setRaw(false)}>Formatado</button>
        <button type="button" className="segment" aria-pressed={raw} onClick={() => setRaw(true)}>Original</button>
      </fieldset>}
      <CopyActions label="Ações do conteúdo" onFail={onFail} actions={[{ id: 'body', label: 'Copiar conteúdo', Icon: Copy, text: copyText }]} />
    </div>
    {body.size > FORMAT_MAX && <p className="hint">Grande demais para formatar: aparece como chegou.</p>}
    {tree ? <JsonTree node={tree} />
      : table ? <PairsTable rows={table} onFail={onFail} />
      : decoded ? <>
        <p className="hint">Base64 · {sizeText(decoded.bytes)} decodificado{decoded.decoded === null && ': não é texto. Use Original para ver o valor.'}</p>
        {decoded.decoded !== null && <BodyText text={decoded.decoded} label={label} />}
      </>
      : <BodyText text={shown ?? text} label={label} />}
  </>;
}

const Headers = ({ headers, onFail }: { headers: Record<string, string>; onFail: () => void }) => Object.keys(headers).length
  ? <dl className="log-fields request-headers">{Object.entries(headers).map(([name, value]) => <Field key={name} label={name} value={value} onFail={onFail} />)}</dl>
  : <p className="hint">Sem cabeçalhos.</p>;

/** What the app sent and received, complete, loaded when the line is opened (never with the list). */
export function RequestDetail({ sessionId, id, host, onFail, onLoad }: { sessionId: string; id: string; host?: string; onFail: () => void; onLoad?: (detail: Detail | null) => void }) {
  const [detail, setDetail] = useState<Detail | null | undefined>(undefined);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let live = true;
    window.runner.invoke('session.request', { sessionId, id }).then(
      result => { if (live) { setDetail(result as Detail | null); onLoad?.(result as Detail | null); } },
      error => { if (live) setFailure(explain(error)); });
    return () => { live = false; };
  }, [sessionId, id, onLoad]);
  const save = (part: 'request' | 'response') => () => { void window.runner.invoke('session.requestSave', { sessionId, id, part }).catch(error => setFailure(explain(error))); };
  if (failure) return <p role="alert">{failure}</p>;
  if (detail === undefined) return <p className="hint">Carregando…</p>;
  if (detail === null) return <p className="hint">Os detalhes desta requisição não estão mais disponíveis.</p>;
  const status = detail.failed ? 'falhou' : String(detail.status ?? 'sem resposta');
  const size = sizeText(detail.response.kind === 'unavailable' ? detail.response.announced ?? 0 : detail.response.size);
  const outcome = detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : detail.status === undefined ? 'Sem resposta' : statusLabel(detail.status);
  const params = queryOf(detail.url);
  return <div className="request-detail" data-testid="request-detail">
    <dl className="log-fields">
      <Field label="Status" value={outcome} onFail={onFail} facet={{ key: 'status', value: detail.status === undefined ? '' : String(detail.status) }}><span className="log-status" data-tone={statusTone(status)}>{outcome}</span></Field>
      <Field label="Método" value={detail.method} onFail={onFail} facet={{ key: 'method', value: detail.method }} />
      <Field label="URL" value={detail.url} onFail={onFail} />
      {detail.durationMs !== undefined && <Field label="Tempo" value={durationText(detail.durationMs)} onFail={onFail} />}
      <Field label="Tamanho" value={size} onFail={onFail} />
      {host && <Field label="Servidor" value={host} onFail={onFail} facet={{ key: 'host', value: host }} />}
    </dl>
    {detail.bodiesNotStored && <p className="hint">Conteúdo de {detail.bodiesNotStored} não é guardado: não termina enquanto a página está aberta.</p>}
    {params.length > 0 && <Section title={`Parâmetros da URL (${params.length})`}><PairsTable rows={params} onFail={onFail} /></Section>}
    <Section title="Cabeçalhos da requisição"><Headers headers={detail.requestHeaders} onFail={onFail} /></Section>
    <Section title="Cabeçalhos da resposta"><Headers headers={detail.responseHeaders} onFail={onFail} /></Section>
    <Section title="Enviado"><BodyView body={detail.request} label="Conteúdo enviado" save={save('request')} onFail={onFail} /></Section>
    <Section title="Resposta" open><BodyView body={detail.response} label="Conteúdo da resposta" save={save('response')} onFail={onFail} /></Section>
  </div>;
}
