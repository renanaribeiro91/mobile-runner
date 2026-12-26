import { useCallback, useState } from 'react';
import { Field } from '../../../values/field/components/Field';
import { LogFlyout } from '../../flyout/components/LogFlyout';
import { copyActionsOf } from '../../../export/model/log-copy';
import { levelLabels, shortChannelLabels } from '../../../reading/constants/log-labels.constants';
import { facetValue, httpParts, plain, preview, time } from '../../../reading/model/log-model';
import type { Facet, LogEvent } from '../../../reading/types/log-model.types';
import { LogCells } from '../../../table/line/components/LogCells';
import { Highlight } from '../../../table/line/components/Highlight';
import { RequestDetail } from '../../../request/detail/components/RequestDetail';
import type { Detail } from '../../../request/detail/types/request-detail.types';
import { StackTrace } from '../../../values/stack/components/StackTrace';
import { ValueTree } from '../../../values/tree/components/ValueTree';
import { textArgs } from '../../../values/tree/model/value-node';
import { MAX_OCCURRENCES } from '../constants/log-event-detail.constants.ts';

/** The event picked in the list, whole: a request with its exchange, a message with its object, its stack and each time it happened. */
export function LogEventDetail({ members, sessionId, needle, net, onClose, onFacet, onFail }: { members: LogEvent[]; sessionId: string; needle: string; net: boolean; onClose: () => void; onFacet: (facet: Facet) => void; onFail: () => void }) {
  const first = members[0];
  const [read, setRead] = useState<{ id?: string; detail: Detail | null }>();
  const loaded = read && read.id === first.id ? read.detail : null;
  const setLoaded = useCallback((detail: Detail | null) => setRead({ id: first.id, detail }), [first.id]);
  const when = new Date(first.ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).concat(`.${String(new Date(first.ts).getMilliseconds()).padStart(3, '0')}`);
  const http = first.channel === 'http' && first.id;
  const args = first.detail?.args ?? (first.channel === 'http' ? null : textArgs(plain(first.message)));
  const outcome = first.channel === 'activity' && first.detail ? [first.detail.ok !== undefined && (first.detail.ok ? 'Deu certo' : 'Não deu certo'), first.detail.ms !== undefined && `${first.detail.ms} ms`].filter(Boolean).join(' · ') : '';
  return <LogFlyout title={http ? `${httpParts(first)?.method ?? 'HTTP'} ${httpParts(first)?.path ?? ''}` : preview(first.message).first || 'Evento'} onClose={onClose} onFail={onFail} onFacet={onFacet} {...copyActionsOf(members, loaded)}>
    {http ? <RequestDetail sessionId={sessionId} id={first.id as string} host={first.detail?.host} onFail={onFail} onLoad={setLoaded} /> : <dl className="log-fields">
        <Field label="Nível" value={levelLabels[first.severity]} onFail={onFail} facet={{ key: 'level', value: facetValue(first, 'level') }} />
        <Field label="Origem" value={shortChannelLabels[first.channel]} onFail={onFail} facet={{ key: 'origin', value: first.channel }} />
        <Field label="Hora" value={when} onFail={onFail} />
        {first.source && <Field label="Fonte" value={first.source} onFail={onFail} facet={{ key: 'source', value: first.source }} />}
        {first.code && <Field label="Código" value={first.code} onFail={onFail} facet={{ key: 'code', value: first.code }} />}
        {first.detail?.group && <Field label="Grupo" value={first.detail.group.path.join(' › ')} onFail={onFail} />}
        {first.detail?.url && <Field label="Origem do código" value={`${first.detail.url}${first.detail.line ? `:${first.detail.line}` : ''}`} onFail={onFail} />}
        {outcome && <Field label="Resultado" value={outcome} onFail={onFail}><span data-testid="activity-detail">{outcome}</span></Field>}
        <Field label="Mensagem" value={plain(first.message).trim()} onFail={onFail}><pre className="log-full"><Highlight text={plain(first.message).trim()} needle={needle} /></pre></Field>
    </dl>}
    {first.detail?.times && <p className="log-code" data-testid="sw-times">{first.detail.times.length} ocorrências: {first.detail.times.map(time).join(' · ')}</p>}
    {args && <ValueTree args={args} />}
    {first.detail && first.channel !== 'activity' && <StackTrace detail={first.detail} />}
    {members.length > 1 && <ol className="log-occurrences" aria-label={`${members.length} ocorrências`}>{members.slice(-MAX_OCCURRENCES).map((log, at) => <li key={at} className="log-occurrence"><LogCells log={log} needle={needle} net={net} /></li>)}</ol>}
    {members.length > MAX_OCCURRENCES && <p className="log-code">Mostrando as últimas {MAX_OCCURRENCES} de {members.length} ocorrências. Copiar tudo leva todas.</p>}
  </LogFlyout>;
}
