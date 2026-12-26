import { useSlow } from '../../../../../shared/timing/hooks/use-slow';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { TabNotice } from '../../../workspace/tabs/components/TabNotice';
import { useMeasures } from '../hooks/use-measures';
import { measureRows } from '../model/measure-rows';
import { CollectButton } from './CollectButton';
import { MemoryCurve } from './MemoryCurve';

/** How the page is doing, read every two seconds (longer while it does not answer), with the same rows in every mode: memory with its recent curve, DOM, listeners, the time in scripts and layout, loading and frame rate. */
export function PerformancePanel({ sessionId, live }: { sessionId: string; live: boolean }) {
  const { now, curve, problem, readNow, collect } = useMeasures(sessionId, live);
  const slow = useSlow(!now && !problem);
  return <div className="perf-panel" data-testid="performance-panel">
    {problem && <TabNotice tab="performance" problem={problem} onRetry={readNow} />}
    {!now && !problem && !live && <SessionNotice tone="info" title="Desempenho indisponível" testId="inspector-notice-performance">O desempenho só é medido com a sessão em execução e esta aba à frente.</SessionNotice>}
    {!now && !problem && live && slow && <TabNotice tab="performance" problem={{ kind: 'failed', reason: 'O app demorou para responder à medição.' }} onRetry={readNow} />}
    {!now && !problem && live && !slow && <p className="inspector-loading" role="status">Medindo a página…</p>}
    {now && <>
      <div className="perf-head"><MemoryCurve curve={curve} />{now.canCollect !== false && <CollectButton onCollect={collect} />}</div>
      <dl className="perf-grid">{measureRows(now).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {now.collected && <p className="hint">Lixo coletado antes desta medida.</p>}
    </>}
  </div>;
}
