import { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { SessionNotice } from '../../workspace/components/SessionNotice';
import { TabNotice, type TabProblem } from '../../workspace/components/TabNotice';
import { useSlow } from '../../shared/hooks/use-slow';
import { StoreDetail } from './StoreDetail';
import type { Entry } from '../model/store.types';
import { useStore } from '../hooks/use-store';

/** Said when the first reading takes too long (`useSlow`): the person never waits on an endless "Procurando". */
const STORE_SLOW: TabProblem = { kind: 'failed', reason: 'O app demorou para responder sobre o store.' };
const label = (entry: Entry) => entry.type === 'INIT' ? 'INIT' : (entry.action as { type?: string } | null)?.type ?? entry.type;

/** The actions of the app's store (NgRx or Redux: found in the page by the Runner, or through the Redux DevTools protocol the app speaks), each with the state after it and what it changed. */
export function StorePanel({ sessionId, live }: { sessionId: string; live: boolean }) {
  const { entries, info, problem, readNow, chosen, choose, detail, detailProblem, retryDetail } = useStore(sessionId, live);
  // The format stays as chosen from one action to the next.
  const [raw, setRaw] = useState(false);
  const [rawDiff, setRawDiff] = useState(false);
  const slow = useSlow(!info && !problem);
  if (problem && !info) return <TabNotice tab="store" problem={problem} onRetry={readNow} />;
  if (!info && !live) return <SessionNotice tone="info" title="Store indisponível" testId="inspector-notice-store">O store só é lido com a sessão em execução e esta aba à frente.</SessionNotice>;
  if (!info && slow) return <TabNotice tab="store" problem={STORE_SLOW} onRetry={readNow} />;
  if (!info) return <p className="inspector-loading" role="status">Procurando o store do app…</p>;
  if (!info.available && !entries.length) return <SessionNotice tone="info" title="Nenhum store conectado" testId="inspector-notice-store">{info.message}</SessionNotice>;
  return <div className="store-panel">
    {problem && <TabNotice tab="store" problem={problem} onRetry={readNow} />}
    <div className="store-list">
      <div className="store-head" aria-hidden="true"><span>Hora</span><span>Ação</span></div>
      <ul className="store-actions" aria-label="Ações do store">
        {entries.map(entry => <li key={entry.n}><button type="button" aria-pressed={chosen === entry.n} onClick={() => choose(entry.n)}>
          <time dateTime={new Date(entry.t).toISOString()}>{new Date(entry.t).toLocaleTimeString('pt-BR')}</time><span>{label(entry)}</span></button></li>)}
      </ul>
    </div>
    <div className="store-detail">
      {chosen === null && <p className="hint"><RotateCw size={iconSize.sm} aria-hidden="true" /> Escolha uma ação para ver o estado depois dela e o que ela mudou.</p>}
      {chosen !== null && detailProblem && <TabNotice tab="store" problem={detailProblem} onRetry={retryDetail} />}
      {chosen !== null && detail && !detailProblem && <StoreDetail detail={detail} raw={raw} setRaw={setRaw} rawDiff={rawDiff} setRawDiff={setRawDiff} />}
    </div>
  </div>;
}
