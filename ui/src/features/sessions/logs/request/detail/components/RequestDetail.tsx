import { invoke } from '../../../../../../shared/runner/model/runner';
import { useEffect, useState } from 'react';
import { explain } from '../../../../../../shared/runner/model/runner-error';
import { Field } from '../../../values/field/components/Field';
import { statusLabel, statusTone } from '../../../reading/model/log-model';
import { queryOf } from '../../body/model/format';
import { bytesText } from '../../../../../../../../src/shared/domain/values/size/bytes.mjs';
import type { Detail } from '../types/request-detail.types';
import { durationText } from '../model/request-text';
import { PairsTable } from '../../body/components/PairsTable';
import { LazySection } from './LazySection';
import { BodyView } from '../../body/components/BodyView';
import { RequestHeaders } from './RequestHeaders';

/** What the app sent and received, complete, loaded when the line is opened (never with the list). */
export function RequestDetail({ sessionId, id, host, onFail, onLoad }: { sessionId: string; id: string; host?: string; onFail: () => void; onLoad?: (detail: Detail | null) => void }) {
  const [detail, setDetail] = useState<Detail | null | undefined>(undefined);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let live = true;
    invoke('session.request', { sessionId, id }).then(
      result => { if (live) { setDetail(result as Detail | null); onLoad?.(result as Detail | null); } },
      error => { if (live) setFailure(explain(error)); });
    return () => { live = false; };
  }, [sessionId, id, onLoad]);
  const save = (part: 'request' | 'response') => () => { void invoke('session.requestSave', { sessionId, id, part }).catch(error => setFailure(explain(error))); };
  if (failure) return <p role="alert">{failure}</p>;
  if (detail === undefined) return <p className="hint">Carregando…</p>;
  if (detail === null) return <p className="hint">Os detalhes desta requisição não estão mais disponíveis.</p>;
  const status = detail.failed ? 'falhou' : String(detail.status ?? 'sem resposta');
  const size = bytesText(detail.response.kind === 'unavailable' ? detail.response.announced ?? 0 : detail.response.size);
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
    {params.length > 0 && <LazySection title={`Parâmetros da URL (${params.length})`}><PairsTable rows={params} onFail={onFail} /></LazySection>}
    <LazySection title="Cabeçalhos da requisição"><RequestHeaders headers={detail.requestHeaders} onFail={onFail} /></LazySection>
    <LazySection title="Cabeçalhos da resposta"><RequestHeaders headers={detail.responseHeaders} onFail={onFail} /></LazySection>
    <LazySection title="Enviado"><BodyView body={detail.request} label="Conteúdo enviado" save={save('request')} onFail={onFail} /></LazySection>
    <LazySection title="Resposta" open><BodyView body={detail.response} label="Conteúdo da resposta" save={save('response')} onFail={onFail} /></LazySection>
  </div>;
}
