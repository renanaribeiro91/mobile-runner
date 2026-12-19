import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { iconSize } from '../icons';
import { SessionNotice } from './SessionNotice';
import { TabNotice, problemOf, type TabProblem } from './TabNotice';
import { useBackoffPoll } from './use-backoff-poll';
import { useSlow } from './use-slow';
import { DataTree } from './ValueTree';

type Entry = { n: number; type: string; t: number; action: unknown };
type Diff = { path: string; kind: 'added' | 'removed' | 'changed'; before?: unknown; after?: unknown };
type Snapshot = { available: boolean; message?: string; reason?: string; actions: Entry[]; last: number; state?: unknown; diff?: Diff[] };
/** How long the first reading may take before the tab says so and offers to try again: the person never waits on an endless "Procurando". */
const STORE_WAIT_MS = 8000;
const STORE_SLOW: TabProblem = { kind: 'failed', reason: 'O app demorou para responder sobre o store.' };
const label = (entry: Entry) => entry.type === 'INIT' ? 'INIT' : (entry.action as { type?: string } | null)?.type ?? entry.type;

/** The actions of the app's store (NgRx or Redux: found in the page by the Runner, or through the Redux DevTools protocol the app speaks), each with the state after it and what it changed. */
export function StorePanel({ sessionId, live }: { sessionId: string; live: boolean }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState(0);
  const [info, setInfo] = useState<Snapshot | null>(null);
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [detail, setDetail] = useState<Snapshot | null>(null);
  const [detailProblem, setDetailProblem] = useState<TabProblem | null>(null);
  const [detailTries, setDetailTries] = useState(0);
  const [raw, setRaw] = useState(false);
  const [rawDiff, setRawDiff] = useState(false);

  const last = useRef(0);
  const read = useCallback(() => window.runner.invoke('inspector.store', { sessionId, since: last.current }).then(value => {
    const snapshot = value as Snapshot;
    setInfo(snapshot); setProblem(null);
    // The app reloaded and its counter restarted: what was kept belongs to the old run, and the next read starts from zero.
    if (snapshot.last < last.current) { last.current = 0; setCursor(0); setEntries([]); setChosen(null); setDetail(null); setDetailProblem(null); return; }
    if (snapshot.actions.length) { last.current = snapshot.actions.at(-1)!.n; setCursor(last.current); setEntries(current => [...current, ...snapshot.actions].slice(-200)); }
  }, failure => { setProblem(problemOf(failure)); throw failure; }), [sessionId]);
  const readNow = useBackoffPoll(read, live);

  useEffect(() => {
    if (chosen === null) return;
    let current = true;
    window.runner.invoke('inspector.store', { sessionId, state: chosen, ...(chosen > 1 ? { previous: chosen - 1 } : {}), since: cursor }).then(
      value => { if (current) { setDetail(value as Snapshot); setDetailProblem(null); } },
      failure => { if (current) setDetailProblem(problemOf(failure)); });
    return () => { current = false; };
  }, [sessionId, chosen, cursor, detailTries]);

  const choose = (n: number) => { if (n !== chosen) { setDetail(null); setDetailProblem(null); setChosen(n); } };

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
      {chosen !== null && detailProblem && <TabNotice tab="store" problem={detailProblem} onRetry={() => { setDetailProblem(null); setDetailTries(count => count + 1); }} />}
      {chosen !== null && detail && !detailProblem && <>
        <div className="store-state-head"><h3>O que mudou</h3>{detail.diff?.length ? <FormatToggle label="Formato do que mudou" raw={rawDiff} set={setRawDiff} /> : null}</div>
        {detail.diff?.length ? rawDiff ? <div className="store-json"><pre className="store-raw">{JSON.stringify(detail.diff, null, 2)}</pre></div> : <ul className="store-diff">{detail.diff.map(item => <li key={item.path} data-kind={item.kind}><code>{item.path}</code> {item.kind === 'changed' ? <><DataTree value={item.before} /><span className="store-arrow" aria-label="virou">→</span><DataTree value={item.after} /></> : item.kind === 'added' ? <><span className="store-kind">adicionado</span><DataTree value={item.after} /></> : <span className="store-kind">removido</span>}</li>)}</ul>
          : <p className="hint">Esta ação não mudou o estado.</p>}
        <div className="store-state-head"><h3>Estado depois da ação</h3><FormatToggle label="Formato do estado" raw={raw} set={setRaw} /></div>
        <div className="store-json">{raw ? <pre className="store-raw">{JSON.stringify(detail.state, null, 2)}</pre> : <DataTree value={detail.state} />}</div>
      </>}
    </div>
  </div>;
}

function FormatToggle({ label, raw, set }: { label: string; raw: boolean; set: (raw: boolean) => void }) {
  return <fieldset className="segmented"><legend className="sr-only">{label}</legend>
    <button type="button" className="segment" aria-pressed={!raw} onClick={() => set(false)}>Formatado</button>
    <button type="button" className="segment" aria-pressed={raw} onClick={() => set(true)}>Original</button>
  </fieldset>;
}
