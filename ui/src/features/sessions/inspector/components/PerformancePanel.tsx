import { invoke } from '../../../../shared/runner/runner';
import { useCallback, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { TabNotice, problemOf, type TabProblem } from '../../workspace/components/TabNotice';
import { SessionNotice } from '../../workspace/components/SessionNotice';
import { useBackoffPoll } from '../../shared/hooks/use-backoff-poll';
import { useSlow } from '../../shared/hooks/use-slow';
import { bytesText } from '../../../../../../src/shared/domain/values/bytes.mjs';

type Metrics = { at: string; collected: boolean; canCollect?: boolean; loadSeconds?: number; firstPaintSeconds?: number; resources?: number; fps?: number; heapUsedBytes?: number; heapTotalBytes?: number; domNodes?: number; documents?: number; eventListeners?: number; layouts?: number; styleRecalcs?: number; layoutSeconds?: number; scriptSeconds?: number };
const HISTORY = 30;
// What the page's engine does not expose is a dash, the same one in every mode.
const NONE = '—';
const memory = (value?: number) => value === undefined ? NONE : bytesText(value);
const ms = (seconds?: number) => seconds === undefined ? NONE : `${Math.round(seconds * 1000)} ms`;
const count = (value?: number) => value === undefined ? NONE : value.toLocaleString('pt-BR');

/** How the page is doing, read every two seconds (longer while it does not answer), with the same rows in every mode: memory with its recent curve, DOM, listeners, the time in scripts and layout, loading and frame rate. */
export function PerformancePanel({ sessionId, live }: { sessionId: string; live: boolean }) {
  const [now, setNow] = useState<Metrics | null>(null);
  const [curve, setCurve] = useState<number[]>([]);
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [collecting, setCollecting] = useState(false);
  const read = useCallback((gc = false) => invoke('inspector.performance', { sessionId, ...(gc ? { gc: true } : {}) }).then(value => {
    const metrics = value as Metrics;
    setNow(metrics); setProblem(null);
    if (metrics.heapUsedBytes !== undefined) setCurve(previous => [...previous, metrics.heapUsedBytes as number].slice(-HISTORY));
  }, failure => { setProblem(problemOf(failure)); throw failure; }), [sessionId]);
  const readNow = useBackoffPoll(() => read(), live);

  const slow = useSlow(!now && !problem);
  const peak = Math.max(1, ...curve);
  // Only what tells whether the page is healthy: memory, DOM size, listeners and the time spent so far in scripts and layout.
  const rows: [string, string][] = now ? [['Memória em uso', memory(now.heapUsedBytes)], ['Nós do DOM', count(now.domNodes)], ['Listeners', count(now.eventListeners)],
    ['Tempo em scripts, desde que a página abriu', ms(now.scriptSeconds)], ['Tempo em layout, desde que a página abriu', ms(now.layoutSeconds)],
    ['Carregamento da página', ms(now.loadSeconds)], ['Primeira pintura', ms(now.firstPaintSeconds)], ['Recursos carregados', count(now.resources)], ['Quadros por segundo', count(now.fps)]] : [];
  return <div className="perf-panel" data-testid="performance-panel">
    {problem && <TabNotice tab="performance" problem={problem} onRetry={readNow} />}
    {!now && !problem && !live && <SessionNotice tone="info" title="Desempenho indisponível" testId="inspector-notice-performance">O desempenho só é medido com a sessão em execução e esta aba à frente.</SessionNotice>}
    {!now && !problem && live && slow && <TabNotice tab="performance" problem={{ kind: 'failed', reason: 'O app demorou para responder à medição.' }} onRetry={readNow} />}
    {!now && !problem && live && !slow && <p className="inspector-loading" role="status">Medindo a página…</p>}
    {now && <>
      <div className="perf-head">
        {curve.length > 1 ? <svg className="perf-curve" viewBox={`0 0 ${HISTORY} 20`} preserveAspectRatio="none" role="img" aria-label="Memória em uso nas últimas medições">
          <polyline fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" points={curve.map((value, index) => `${index},${20 - (value / peak) * 18}`).join(' ')} /></svg> : <span className="perf-spacer" />}
        {now.canCollect !== false && <button type="button" disabled={collecting} onClick={() => { setCollecting(true); void read(true).catch(() => {}); setTimeout(() => setCollecting(false), 800); }}><Trash2 size={iconSize.md} aria-hidden="true" />Coletar lixo</button>}
      </div>
      <dl className="perf-grid">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {now.collected && <p className="hint">Lixo coletado antes desta medida.</p>}
    </>}
  </div>;
}
