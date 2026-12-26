import { HISTORY } from '../constants/performance-panel.constants.ts';

export function MemoryCurve({ curve }: { curve: number[] }) {
  if (curve.length < 2) return <span className="perf-spacer" />;
  const peak = Math.max(1, ...curve);
  return <svg className="perf-curve" viewBox={`0 0 ${HISTORY} 20`} preserveAspectRatio="none" role="img" aria-label="Memória em uso nas últimas medições">
    <polyline fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" points={curve.map((value, index) => `${index},${20 - (value / peak) * 18}`).join(' ')} /></svg>;
}
